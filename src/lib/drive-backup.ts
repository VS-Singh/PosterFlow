import 'server-only';
import { createHash } from 'crypto';
import { Readable } from 'stream';
import type { drive_v3 } from 'googleapis';
import { createAdminClient } from './supabase/server';
import { driveErrorMessage, findOrCreateFolder, getDrive } from './drive';

/**
 * Google Drive as the second home for PosterFlow's records.
 *
 * The database stays the source of truth (it enforces numbering, limits and
 * transactions). Drive gets:
 *   1. Nightly JSON backups of every table   → "<root>/PosterFlow Backups"
 *   2. poster.json / video.json mirrors       → inside each item's own Drive folder
 *   3. Verification that Drive matches the database
 *   4. Archives of logs older than 12 months  → "<root>/PosterFlow Archive"
 *
 * Secrets are never written to Drive: OAuth/Page tokens and resumable-upload
 * session URLs are replaced with "[excluded]".
 */

export const BACKUP_FOLDER = 'PosterFlow Backups';
export const ARCHIVE_FOLDER = 'PosterFlow Archive';
export const KEEP_BACKUPS = 30;
export const ARCHIVE_AFTER_DAYS = 365;

const TABLES = [
  'roles', 'profiles', 'role_permissions', 'user_permission_overrides',
  'publishing_batches', 'posters', 'poster_versions', 'poster_slides', 'reviews', 'comments', 'manager_decisions', 'publishing_records',
  'videos', 'video_versions', 'video_reviews', 'video_comments', 'video_decisions', 'video_publishing_records', 'video_upload_sessions',
  'social_publications', 'social_connections', 'drive_settings', 'activity_logs', 'audit_logs',
] as const;

/** Columns that must never leave the database. */
const SECRET_COLUMNS: Record<string, string[]> = {
  drive_settings: ['refresh_token_encrypted'],
  social_connections: ['page_token_encrypted', 'pending_pages_encrypted'],
  video_upload_sessions: ['session_uri'],
};

type Row = Record<string, unknown>;
const JSON_MIME = 'application/json';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const stable = (v: unknown) => JSON.stringify(v, null, 2);

function redact(table: string, rows: Row[]): Row[] {
  const cols = SECRET_COLUMNS[table];
  if (!cols) return rows;
  return rows.map((r) => {
    const copy = { ...r };
    for (const c of cols) if (c in copy && copy[c] != null) copy[c] = '[excluded]';
    return copy;
  });
}

/** Reads a whole table in pages of 1000 (ordered when the table has an id column). */
async function readTable(table: string): Promise<{ rows: Row[]; error?: string }> {
  const db = createAdminClient();
  const rows: Row[] = [];
  for (let from = 0; ; from += 1000) {
    let res = await db.from(table).select('*').order('id', { ascending: true }).range(from, from + 999);
    if (res.error && /column .*id.* does not exist|failed to parse order/i.test(res.error.message)) {
      res = await db.from(table).select('*').range(from, from + 999);
    }
    if (res.error) return { rows, error: res.error.message };
    rows.push(...((res.data ?? []) as Row[]));
    if (!res.data || res.data.length < 1000) break;
  }
  return { rows: redact(table, rows) };
}

async function rootFolder() {
  const { drive, settings } = await getDrive({ requireFolder: true });
  return { drive, rootId: settings.folder_id!, email: (settings as unknown as { connected_email?: string }).connected_email ?? null };
}

async function uploadJson(drive: drive_v3.Drive, args: { folderId: string; name: string; json: string; appProperties: Record<string, string>; fileId?: string }) {
  const media = { mimeType: JSON_MIME, body: Readable.from(Buffer.from(args.json, 'utf8')) };
  if (args.fileId) {
    const res = await drive.files.update({ fileId: args.fileId, media, requestBody: { appProperties: args.appProperties }, fields: 'id,webViewLink,size', supportsAllDrives: true });
    return res.data;
  }
  const res = await drive.files.create({
    requestBody: { name: args.name, parents: [args.folderId], mimeType: JSON_MIME, appProperties: args.appProperties },
    media,
    fields: 'id,webViewLink,size',
    supportsAllDrives: true,
  });
  return res.data;
}

async function downloadText(drive: drive_v3.Drive, fileId: string) {
  const res = await drive.files.get({ fileId, alt: 'media', supportsAllDrives: true }, { responseType: 'arraybuffer' });
  return Buffer.from(res.data as unknown as ArrayBuffer).toString('utf8');
}

async function listByProperty(drive: drive_v3.Drive, key: string, value: string, fields = 'id,name,parents,appProperties,createdTime,size,webViewLink') {
  const out: drive_v3.Schema$File[] = [];
  let pageToken: string | undefined;
  do {
    const res = await drive.files.list({
      q: `appProperties has { key='${key}' and value='${value}' } and trashed = false`,
      fields: `nextPageToken, files(${fields})`,
      pageSize: 1000,
      pageToken,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });
    out.push(...(res.data.files ?? []));
    pageToken = res.data.nextPageToken ?? undefined;
  } while (pageToken);
  return out;
}

// ---------------------------------------------------------------- 1. Backups

export interface BackupResult {
  fileId: string;
  name: string;
  link: string | null;
  bytes: number;
  counts: Record<string, number>;
  skipped: Record<string, string>;
  verified: boolean;
  trashed: number;
}

/** Exports every table to one JSON file in Drive, verifies it by reading it back, keeps the newest 30. */
export async function runBackup(): Promise<BackupResult> {
  const { drive, rootId } = await rootFolder();
  const folderId = await findOrCreateFolder(drive, BACKUP_FOLDER, rootId);

  const tables: Record<string, Row[]> = {};
  const counts: Record<string, number> = {};
  const skipped: Record<string, string> = {};
  for (const t of TABLES) {
    const { rows, error } = await readTable(t);
    if (error) {
      skipped[t] = error;
      continue;
    }
    tables[t] = rows;
    counts[t] = rows.length;
  }
  const createdAt = new Date().toISOString();
  const doc = {
    format: 'posterflow.backup/1',
    created_at: createdAt,
    note: 'Secrets (OAuth/Page tokens, upload session URLs) are excluded. Login accounts live in Supabase Auth and are referenced by id/email in "profiles".',
    counts,
    skipped,
    tables,
  };
  const json = stable(doc);
  const name = `posterflow-backup-${createdAt.slice(0, 16).replace(':', '-')}Z.json`;
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const file = await uploadJson(drive, { folderId, name, json, appProperties: { pfBackup: '1', pfRows: String(total), pfHash: sha(json) } });

  // Read it back and compare: a backup only counts once Drive returns exactly what we wrote.
  const back = await downloadText(drive, file.id!);
  const verified = sha(back) === sha(json);
  if (!verified) throw new Error(`Backup ${name} was uploaded but reading it back gave different content.`);

  // Retention: newest KEEP_BACKUPS stay; older ones go to Drive trash (recoverable for 30 days).
  const all = (await listByProperty(drive, 'pfBackup', '1')).sort((a, b) => (b.createdTime ?? '').localeCompare(a.createdTime ?? ''));
  let trashed = 0;
  for (const old of all.slice(KEEP_BACKUPS)) {
    await drive.files.update({ fileId: old.id!, requestBody: { trashed: true }, supportsAllDrives: true });
    trashed++;
  }
  return { fileId: file.id!, name, link: file.webViewLink ?? null, bytes: Buffer.byteLength(json), counts, skipped, verified, trashed };
}

export async function listBackups(limit = 10) {
  const { drive } = await rootFolder();
  const all = (await listByProperty(drive, 'pfBackup', '1')).sort((a, b) => (b.createdTime ?? '').localeCompare(a.createdTime ?? ''));
  return all.slice(0, limit).map((f) => ({ id: f.id!, name: f.name ?? '', createdTime: f.createdTime ?? null, size: Number(f.size ?? 0), link: f.webViewLink ?? null, rows: Number(f.appProperties?.pfRows ?? 0) }));
}

// ---------------------------------------------------------------- 2. Item mirrors

export type ItemKind = 'poster' | 'video';
type People = Map<string, { name: string; email: string }>;

const ITEM_TABLES = {
  poster: { main: 'posters', children: { versions: 'poster_versions', slides: 'poster_slides', reviews: 'reviews', comments: 'comments', decisions: 'manager_decisions', publishing_records: 'publishing_records' }, fk: 'poster_id', file: 'poster.json' },
  video: { main: 'videos', children: { versions: 'video_versions', reviews: 'video_reviews', comments: 'video_comments', decisions: 'video_decisions', publishing_records: 'video_publishing_records' }, fk: 'video_id', file: 'video.json' },
} as const;
const SOCIAL_COLS = 'id,platform,status,caption,external_id,external_url,error,attempts,created_by,created_at,published_at,poster_id,video_id';
const PEOPLE_KEYS = ['designer_id', 'uploaded_by', 'reviewer_id', 'author_id', 'manager_id', 'selected_by', 'published_by', 'created_by'];
const md5 = (s: string) => createHash('md5').update(s, 'utf8').digest('hex');

// Deterministic order (created_at, then id) so an unchanged item always produces the same hash.
const sorted = (rows: Row[]) =>
  [...rows].sort((a, b) => String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')) || String(a.id ?? '').localeCompare(String(b.id ?? '')));

async function loadPeople(): Promise<People> {
  const { data } = await createAdminClient().from('profiles').select('id,full_name,email');
  return new Map((data ?? []).map((p) => [p.id as string, { name: p.full_name as string, email: p.email as string }]));
}

/** Pure: the mirror document for one item from already-loaded rows. Same output for the single and bulk paths. */
function composeMirror(kind: ItemKind, item: Row, children: Record<string, Row[]>, people: People) {
  const spec = ITEM_TABLES[kind];
  const ordered: Record<string, Row[]> = {};
  for (const key of [...Object.keys(spec.children), 'social_publications']) {
    // social rows carry poster_id/video_id only for grouping; drop them so both paths match exactly.
    ordered[key] = sorted(children[key] ?? []).map((r) => {
      if (key !== 'social_publications') return r;
      const rest = { ...r };
      delete rest.poster_id;
      delete rest.video_id;
      return rest;
    });
  }
  const ids = new Set<string>();
  const collect = (r: Row) => PEOPLE_KEYS.forEach((k) => typeof r[k] === 'string' && ids.add(r[k] as string));
  collect(item);
  Object.values(ordered).forEach((rows) => rows.forEach(collect));
  const peopleOut = Object.fromEntries([...ids].sort().map((pid) => [pid, people.get(pid) ?? { name: 'Removed member', email: '' }]));
  const body = { format: `posterflow.${kind}/1`, [kind]: item, ...ordered, people: peopleOut };
  const hash = sha(stable(body));
  const json = stable({ ...body, mirrored_at: new Date().toISOString(), source: 'Written by PosterFlow. Edits here are overwritten; the PosterFlow database is the source of truth.' });
  return { json, hash, folderId: (item.drive_folder_id as string | null) ?? null, code: (item.code as string) ?? String(item.id), fileName: spec.file };
}
export type Mirror = ReturnType<typeof composeMirror>;

/** One item (used right after a change). */
export async function buildMirror(kind: ItemKind, id: string, people?: People): Promise<Mirror | null> {
  const db = createAdminClient();
  const spec = ITEM_TABLES[kind];
  const { data: item, error } = await db.from(spec.main).select('*').eq('id', id).maybeSingle();
  if (error) throw new Error(`${spec.main}: ${error.message}`);
  if (!item) return null;
  const children: Record<string, Row[]> = {};
  for (const [key, table] of Object.entries(spec.children)) {
    const { data, error: e } = await db.from(table).select('*').eq(spec.fk, id);
    if (e) throw new Error(`${table}: ${e.message}`);
    children[key] = (data ?? []) as Row[];
  }
  const { data: social, error: sErr } = await db.from('social_publications').select(SOCIAL_COLS).eq(spec.fk, id);
  if (sErr) throw new Error(`social_publications: ${sErr.message}`);
  children.social_publications = (social ?? []) as unknown as Row[];
  return composeMirror(kind, item as Row, children, people ?? (await loadPeople()));
}

/** Every item of every kind, from a handful of bulk queries (fast at any volume). */
async function buildAllMirrors(): Promise<{ kind: ItemKind; id: string; mirror: Mirror }[]> {
  const people = await loadPeople();
  const readAll = async (table: string, cols = '*') => {
    const rows: Row[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await createAdminClient().from(table).select(cols).order('id').range(from, from + 999);
      if (error) throw new Error(`${table}: ${error.message}`);
      rows.push(...((data ?? []) as unknown as Row[]));
      if (!data || data.length < 1000) break;
    }
    return rows;
  };
  const social = await readAll('social_publications', SOCIAL_COLS);
  const out: { kind: ItemKind; id: string; mirror: Mirror }[] = [];
  for (const kind of ['poster', 'video'] as const) {
    const spec = ITEM_TABLES[kind];
    const group = (rows: Row[]) => {
      const m = new Map<string, Row[]>();
      for (const r of rows) {
        const k = r[spec.fk] as string | null;
        if (k) m.set(k, [...(m.get(k) ?? []), r]);
      }
      return m;
    };
    const items = await readAll(spec.main);
    const grouped: Record<string, Map<string, Row[]>> = {};
    for (const [key, table] of Object.entries(spec.children)) grouped[key] = group(await readAll(table));
    grouped.social_publications = group(social);
    for (const item of items) {
      const id = item.id as string;
      const children = Object.fromEntries(Object.entries(grouped).map(([k, m]) => [k, m.get(id) ?? []]));
      out.push({ kind, id, mirror: composeMirror(kind, item, children, people) });
    }
  }
  return out;
}

const mirrorProps = (kind: ItemKind, id: string, m: Mirror) => ({ pfMirror: '1', pfKind: kind, pfId: id, pfHash: m.hash, pfMd5: md5(m.json) });

/** Writes one item's mirror into its Drive folder (creates or updates). */
export async function syncItemMirror(kind: ItemKind, id: string) {
  const m = await buildMirror(kind, id);
  if (!m) return { status: 'gone' as const };
  if (!m.folderId) return { status: 'no-folder' as const };
  const { drive } = await rootFolder();
  const existing = await drive.files.list({
    q: `'${m.folderId}' in parents and appProperties has { key='pfMirror' and value='1' } and trashed = false`,
    fields: 'files(id,appProperties,md5Checksum)',
    pageSize: 5,
    supportsAllDrives: true,
    includeItemsFromAllDrives: true,
  });
  const file = existing.data.files?.[0];
  if (file?.appProperties?.pfHash === m.hash && file.appProperties?.pfMd5 === file.md5Checksum) return { status: 'unchanged' as const };
  await uploadJson(drive, { folderId: m.folderId, name: m.fileName, json: m.json, fileId: file?.id ?? undefined, appProperties: mirrorProps(kind, id, m) });
  return { status: file ? ('updated' as const) : ('created' as const) };
}

export interface MirrorSyncResult {
  items: number;
  created: number;
  updated: number;
  unchanged: number;
  noFolder: string[];
  failed: { code: string; error: string }[];
}

async function listMirrors(drive: drive_v3.Drive) {
  const map = new Map<string, drive_v3.Schema$File>();
  for (const f of await listByProperty(drive, 'pfMirror', '1', 'id,appProperties,md5Checksum')) if (f.appProperties?.pfId) map.set(`${f.appProperties.pfKind}:${f.appProperties.pfId}`, f);
  return map;
}

/**
 * Brings every poster.json / video.json up to date. Only items whose content changed
 * (or whose Drive file was edited by hand) are written.
 */
export async function syncAllMirrors(deadlineMs = Date.now() + 120_000): Promise<MirrorSyncResult> {
  const { drive } = await rootFolder();
  const [existing, all] = await Promise.all([listMirrors(drive), buildAllMirrors()]);
  const out: MirrorSyncResult = { items: all.length, created: 0, updated: 0, unchanged: 0, noFolder: [], failed: [] };
  const todo: { kind: ItemKind; id: string; m: Mirror; file?: drive_v3.Schema$File }[] = [];
  for (const { kind, id, mirror: m } of all) {
    if (!m.folderId) {
      out.noFolder.push(m.code);
      continue;
    }
    const file = existing.get(`${kind}:${id}`);
    if (file?.appProperties?.pfHash === m.hash && file.appProperties?.pfMd5 === file.md5Checksum) out.unchanged++;
    else todo.push({ kind, id, m, file });
  }
  // Up to 4 Drive writes at a time (well within Drive's per-user limits).
  let next = 0;
  const worker = async () => {
    while (next < todo.length) {
      const { kind, id, m, file } = todo[next++];
      if (Date.now() > deadlineMs) {
        out.failed.push({ code: m.code, error: 'Not written yet: stopped to stay within the time limit. The next run continues.' });
        continue;
      }
      try {
        await uploadJson(drive, { folderId: m.folderId!, name: m.fileName, json: m.json, fileId: file?.id ?? undefined, appProperties: mirrorProps(kind, id, m) });
        if (file) out.updated++;
        else out.created++;
      } catch (e) {
        out.failed.push({ code: m.code, error: driveErrorMessage(e) });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, todo.length) }, worker));
  return out;
}

// ---------------------------------------------------------------- 3. Verification

export interface VerifyResult {
  items: number;
  matched: number;
  mismatched: string[];
  missing: string[];
  orphaned: number;
  deepChecked: number;
  latestBackup: { name: string; ageHours: number; tablesChecked: number; problems: string[] } | null;
  clean: boolean;
}

/**
 * Compares every poster.json / video.json with the database:
 *  - the content hash stored on the file must equal the database's current hash, and
 *  - Drive's own MD5 of the file must equal the MD5 recorded when PosterFlow wrote it
 *    (so any edit made directly in Drive is detected without downloading every file).
 * A sample of files is also downloaded and parsed end-to-end, and the latest backup is
 * opened and checked for completeness and for secrets.
 */
export async function verifyDriveCopy(deadlineMs = Date.now() + 120_000, sample = 10): Promise<VerifyResult> {
  const { drive } = await rootFolder();
  const [mirrors, all] = await Promise.all([listMirrors(drive), buildAllMirrors()]);
  const res: VerifyResult = { items: 0, matched: 0, mismatched: [], missing: [], orphaned: 0, deepChecked: 0, latestBackup: null, clean: false };
  const seen = new Set<string>();
  const matchedFiles: { file: drive_v3.Schema$File; mirror: Mirror }[] = [];

  for (const { kind, id, mirror: m } of all) {
    if (!m.folderId) continue;
    res.items++;
    seen.add(`${kind}:${id}`);
    const f = mirrors.get(`${kind}:${id}`);
    if (!f) {
      res.missing.push(m.code);
      continue;
    }
    const sameAsDb = f.appProperties?.pfHash === m.hash;
    // Files written before checksums were recorded have no pfMd5: check those by downloading.
    let untouched = f.appProperties?.pfMd5 ? f.appProperties.pfMd5 === f.md5Checksum : null;
    if (untouched === null) {
      if (Date.now() > deadlineMs) throw new Error('Verification ran out of time. Run it again; results are only reported when complete.');
      untouched = await contentMatches(drive, f.id!, m.hash);
      res.deepChecked++;
    }
    if (sameAsDb && untouched) {
      res.matched++;
      matchedFiles.push({ file: f, mirror: m });
    } else res.mismatched.push(m.code);
  }
  res.orphaned = [...mirrors.keys()].filter((k) => !seen.has(k)).length;

  // End-to-end sample: download and parse a few random files.
  for (const { file, mirror } of matchedFiles.sort(() => Math.random() - 0.5).slice(0, sample)) {
    if (Date.now() > deadlineMs) break;
    if (!(await contentMatches(drive, file.id!, mirror.hash))) {
      res.matched--;
      res.mismatched.push(mirror.code);
    }
    res.deepChecked++;
  }

  const backups = (await listByProperty(drive, 'pfBackup', '1')).sort((a, b) => (b.createdTime ?? '').localeCompare(a.createdTime ?? ''));
  if (backups[0]) {
    const b = backups[0];
    const doc = JSON.parse(await downloadText(drive, b.id!)) as { counts: Record<string, number>; tables: Record<string, Row[]> };
    const problems: string[] = [];
    for (const t of TABLES) {
      const rows = doc.tables?.[t];
      if (!rows) {
        problems.push(`${t}: not in backup`);
        continue;
      }
      if (rows.length !== doc.counts[t]) problems.push(`${t}: ${rows.length} rows but header says ${doc.counts[t]}`);
      for (const c of SECRET_COLUMNS[t] ?? []) if (rows.some((r) => r[c] != null && r[c] !== '[excluded]')) problems.push(`${t}.${c}: secret present`);
    }
    res.latestBackup = { name: b.name ?? '', ageHours: Math.round((Date.now() - new Date(b.createdTime!).getTime()) / 36e5), tablesChecked: TABLES.length, problems };
  }
  res.clean = res.mismatched.length === 0 && res.missing.length === 0 && !!res.latestBackup && res.latestBackup.problems.length === 0 && res.latestBackup.ageHours <= 36;
  return res;
}

async function contentMatches(drive: drive_v3.Drive, fileId: string, hash: string) {
  try {
    const parsed = JSON.parse(await downloadText(drive, fileId)) as Row;
    delete parsed.mirrored_at;
    delete parsed.source;
    return sha(stable(parsed)) === hash;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- 4. Log archive

export interface ArchiveResult {
  cutoff: string;
  months: { file: string; rows: number }[];
  deleted: Record<string, number>;
}

/** Rows older than ARCHIVE_AFTER_DAYS, per log table (for display before running). */
export async function archiveCandidates() {
  const db = createAdminClient();
  const cutoff = new Date(Date.now() - ARCHIVE_AFTER_DAYS * 864e5).toISOString();
  const out: Record<string, number> = {};
  for (const t of ['activity_logs', 'audit_logs']) {
    const { count } = await db.from(t).select('id', { count: 'exact', head: true }).lt('created_at', cutoff);
    out[t] = count ?? 0;
  }
  return { cutoff, counts: out };
}

/**
 * Copies log rows older than 12 months to one JSON file per table per month in Drive,
 * reads every file back to confirm each row is there, and only then deletes those rows.
 */
export async function archiveOldLogs(): Promise<ArchiveResult> {
  const db = createAdminClient();
  const { drive, rootId } = await rootFolder();
  const folderId = await findOrCreateFolder(drive, ARCHIVE_FOLDER, rootId);
  const cutoff = new Date(Date.now() - ARCHIVE_AFTER_DAYS * 864e5).toISOString();
  const result: ArchiveResult = { cutoff, months: [], deleted: {} };

  for (const table of ['activity_logs', 'audit_logs'] as const) {
    const old: Row[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await db.from(table).select('*').lt('created_at', cutoff).order('id').range(from, from + 999);
      if (error) throw new Error(`${table}: ${error.message}`);
      old.push(...((data ?? []) as Row[]));
      if (!data || data.length < 1000) break;
    }
    if (!old.length) continue;

    const byMonth = new Map<string, Row[]>();
    for (const r of old) {
      const m = String(r.created_at).slice(0, 7);
      byMonth.set(m, [...(byMonth.get(m) ?? []), r]);
    }
    const verifiedIds: unknown[] = [];
    for (const [month, rows] of byMonth) {
      const name = `${table}-${month}.json`;
      const found = await drive.files.list({
        q: `'${folderId}' in parents and appProperties has { key='pfArchive' and value='${table}-${month}' } and trashed = false`,
        fields: 'files(id)',
        pageSize: 1,
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
      });
      const existingId = found.data.files?.[0]?.id ?? undefined;
      let merged = rows;
      if (existingId) {
        const prev = JSON.parse(await downloadText(drive, existingId)) as { rows: Row[] };
        const ids = new Set(rows.map((r) => String(r.id)));
        merged = [...(prev.rows ?? []).filter((r) => !ids.has(String(r.id))), ...rows];
      }
      const json = stable({ format: 'posterflow.log-archive/1', table, month, archived_at: new Date().toISOString(), rows: merged });
      const file = await uploadJson(drive, { folderId, name, json, fileId: existingId, appProperties: { pfArchive: `${table}-${month}` } });
      // Read back: every row we are about to delete must be in the file.
      const back = JSON.parse(await downloadText(drive, file.id!)) as { rows: Row[] };
      const inFile = new Set((back.rows ?? []).map((r) => String(r.id)));
      const missing = rows.filter((r) => !inFile.has(String(r.id)));
      if (missing.length) throw new Error(`Archive ${name} is missing ${missing.length} rows after upload; nothing was deleted.`);
      verifiedIds.push(...rows.map((r) => r.id));
      result.months.push({ file: name, rows: rows.length });
    }
    let deleted = 0;
    for (let i = 0; i < verifiedIds.length; i += 500) {
      const chunk = verifiedIds.slice(i, i + 500);
      const { error } = await db.from(table).delete().in('id', chunk as string[]);
      if (error) throw new Error(`Archived to Drive, but removing ${table} rows failed: ${error.message}`);
      deleted += chunk.length;
    }
    result.deleted[table] = deleted;
  }
  return result;
}

// ---------------------------------------------------------------- Drive storage

export async function driveStorage() {
  const { drive } = await getDrive({ requireFolder: false });
  const { data } = await drive.about.get({ fields: 'storageQuota,user(emailAddress)' });
  const q = data.storageQuota ?? {};
  return {
    limit: q.limit ? Number(q.limit) : null,
    usage: Number(q.usage ?? 0),
    usageInDrive: Number(q.usageInDrive ?? 0),
    usageInTrash: Number(q.usageInDriveTrash ?? 0),
    email: data.user?.emailAddress ?? null,
  };
}
