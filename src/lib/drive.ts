import 'server-only';
import { Readable } from 'stream';
import { google, type drive_v3 } from 'googleapis';
import { createAdminClient } from './supabase/server';
import { decryptSecret } from './crypto';

/**
 * Google Drive integration (official googleapis client, Drive API v3).
 *
 * - OAuth 2.0 "web server" flow, offline access → refresh token.
 * - The refresh token is AES-256-GCM encrypted and stored in public.drive_settings,
 *   a table with RLS and no policies (readable only with the service-role key).
 * - Files are NOT made public. The app streams them to signed-in users through
 *   /api/posters/[id]/image, so Drive sharing settings stay as the admin set them.
 * - Each poster gets its own sub-folder ("PF-0007 – Title") inside the configured
 *   destination folder, and every version is stored there as v1_…, v2_… .
 */

export const DRIVE_SCOPES = [
  // Full Drive scope is needed to write into a folder the admin created outside this app.
  // (drive.file only grants access to files the app itself created.)
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/userinfo.email',
  'openid',
];

export class DriveNotReadyError extends Error {}

function requireEnv(name: string) {
  const v = process.env[name];
  if (!v) throw new DriveNotReadyError(`${name} is not set. Add it to your environment (see .env.example).`);
  return v;
}

export function redirectUri() {
  const base = (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/$/, '');
  return `${base}/api/drive/callback`;
}

export function createOAuthClient() {
  return new google.auth.OAuth2(requireEnv('GOOGLE_CLIENT_ID'), requireEnv('GOOGLE_CLIENT_SECRET'), redirectUri());
}

export function buildAuthUrl(state: string) {
  return createOAuthClient().generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent', // always return a refresh token
    include_granted_scopes: true,
    scope: DRIVE_SCOPES,
    state,
  });
}

export async function exchangeCode(code: string) {
  const client = createOAuthClient();
  const { tokens } = await client.getToken(code);
  client.setCredentials(tokens);
  const { data } = await google.oauth2({ version: 'v2', auth: client }).userinfo.get();
  return { tokens, email: data.email ?? null };
}

export interface DriveSettingsRow {
  connected_email: string | null;
  refresh_token_encrypted: string | null;
  scope: string | null;
  folder_id: string | null;
  folder_name: string | null;
  connected_at: string | null;
  last_test_at: string | null;
  last_test_ok: boolean | null;
  last_test_message: string | null;
}

export async function getDriveSettings(): Promise<DriveSettingsRow> {
  const { data, error } = await createAdminClient().from('drive_settings').select('*').eq('id', 1).single();
  if (error) throw new Error(`Could not read Drive settings: ${error.message}`);
  return data as DriveSettingsRow;
}

/** Authorized Drive client. Throws DriveNotReadyError with a human-readable reason. */
export async function getDrive(opts: { requireFolder?: boolean } = { requireFolder: true }) {
  const settings = await getDriveSettings();
  if (!settings.refresh_token_encrypted) {
    throw new DriveNotReadyError('Google Drive is not connected. An admin must connect it in Settings → Google Drive.');
  }
  if (opts.requireFolder && !settings.folder_id) {
    throw new DriveNotReadyError('No destination folder is configured. An admin must set it in Settings → Google Drive.');
  }
  const auth = authorizedClient(settings.refresh_token_encrypted);
  return { drive: google.drive({ version: 'v3', auth }), settings };
}

/**
 * One OAuth client per stored connection, reused across requests on this server
 * instance. googleapis keeps the access token on the client and only refreshes it
 * when it is about to expire, instead of on every Drive call. Reconnecting Drive
 * stores a new encrypted refresh token, which automatically creates a new client.
 */
let cachedAuth: { key: string; client: ReturnType<typeof createOAuthClient> } | null = null;
function authorizedClient(refreshTokenEncrypted: string) {
  if (cachedAuth?.key !== refreshTokenEncrypted) {
    const client = createOAuthClient();
    client.setCredentials({ refresh_token: decryptSecret(refreshTokenEncrypted) });
    cachedAuth = { key: refreshTokenEncrypted, client };
  }
  return cachedAuth.client;
}

/** Confirms the folder exists, is a folder, is not trashed and is writable by the connected account. */
export async function verifyFolder(drive: drive_v3.Drive, folderId: string) {
  let file: drive_v3.Schema$File;
  try {
    const res = await drive.files.get({
      fileId: folderId,
      fields: 'id,name,mimeType,trashed,capabilities(canAddChildren)',
      supportsAllDrives: true,
    });
    file = res.data;
  } catch (e) {
    throw new DriveNotReadyError(
      `Folder ${folderId} was not found or the connected Google account cannot access it. ` +
        'Check the folder ID and that the connected account has Editor access. ' +
        `(${driveErrorMessage(e)})`,
    );
  }
  if (file.mimeType !== 'application/vnd.google-apps.folder') {
    throw new DriveNotReadyError(`"${file.name}" is not a folder.`);
  }
  if (file.trashed) throw new DriveNotReadyError(`Folder "${file.name}" is in the trash.`);
  if (file.capabilities && file.capabilities.canAddChildren === false) {
    throw new DriveNotReadyError(`The connected account cannot add files to "${file.name}". It needs Editor access.`);
  }
  return { id: file.id!, name: file.name ?? '' };
}

export async function createFolder(drive: drive_v3.Drive, name: string, parentId: string) {
  const res = await drive.files.create({
    requestBody: { name, mimeType: 'application/vnd.google-apps.folder', parents: [parentId] },
    fields: 'id,name',
    supportsAllDrives: true,
  });
  return res.data.id!;
}

export async function uploadToDrive(
  drive: drive_v3.Drive,
  args: { folderId: string; name: string; mimeType: string; data: Buffer; description?: string },
) {
  const res = await drive.files.create({
    requestBody: { name: args.name, parents: [args.folderId], description: args.description },
    media: { mimeType: args.mimeType, body: Readable.from(args.data) },
    fields: 'id,name,webViewLink,mimeType,size',
    supportsAllDrives: true,
  });
  if (!res.data.id) throw new Error('Google Drive did not return a file ID.');
  return { id: res.data.id, webViewLink: res.data.webViewLink ?? null };
}

export async function downloadFromDrive(drive: drive_v3.Drive, fileId: string) {
  const res = await drive.files.get(
    { fileId, alt: 'media', supportsAllDrives: true },
    { responseType: 'arraybuffer' },
  );
  return Buffer.from(res.data as unknown as ArrayBuffer);
}

export async function deleteFromDrive(drive: drive_v3.Drive, fileId: string) {
  await drive.files.delete({ fileId, supportsAllDrives: true });
}

export function driveErrorMessage(e: unknown): string {
  const anyE = e as { response?: { data?: { error?: { message?: string } | string; error_description?: string } }; message?: string };
  const data = anyE?.response?.data;
  if (data) {
    if (typeof data.error === 'object' && data.error?.message) return data.error.message;
    if (data.error_description) return data.error_description;
    if (typeof data.error === 'string') return data.error;
  }
  if (anyE?.message === 'invalid_grant') {
    return 'Google authorization expired or was revoked. Reconnect Google Drive in Settings.';
  }
  return anyE?.message ?? String(e);
}

// ---------------------------------------------------------------------------
// Additions for downloads and video storage. Existing functions above are unchanged.
// ---------------------------------------------------------------------------

/**
 * Maps any Drive / OAuth failure to an HTTP status and a message a team member
 * can act on: missing file, revoked authorization, missing permission, or Drive not set up.
 */
export function classifyDriveError(e: unknown): { status: number; message: string } {
  if (e instanceof DriveNotReadyError) return { status: 503, message: e.message };
  const anyE = e as { code?: number | string; status?: number; response?: { status?: number }; message?: string };
  const status = Number(anyE?.response?.status ?? anyE?.status ?? anyE?.code) || 0;
  const msg = String(anyE?.message ?? '');
  if (msg.includes('invalid_grant') || msg.includes('invalid_token') || status === 401) {
    return {
      status: 502,
      message: 'Google Drive authorization has expired or was revoked. An admin must reconnect Google Drive in Settings.',
    };
  }
  if (status === 404) {
    return { status: 404, message: 'The original file could not be found in Google Drive. It may have been deleted or moved.' };
  }
  if (status === 403) {
    return {
      status: 502,
      message: 'The connected Google account no longer has permission to read this file. Check its access to the Drive folder.',
    };
  }
  return { status: 502, message: `Google Drive request failed: ${driveErrorMessage(e)}` };
}

/** Short-lived access token for raw Drive HTTP calls (streaming, resumable uploads). Server only. */
export async function getDriveAccessToken(): Promise<string> {
  const settings = await getDriveSettings();
  if (!settings.refresh_token_encrypted) {
    throw new DriveNotReadyError('Google Drive is not connected. An admin must connect it in Settings → Google Drive.');
  }
  const { token } = await authorizedClient(settings.refresh_token_encrypted).getAccessToken();
  if (!token) throw new DriveNotReadyError('Could not obtain a Google access token. Reconnect Google Drive in Settings.');
  return token;
}

export async function getDriveFileMeta(drive: drive_v3.Drive, fileId: string) {
  const res = await drive.files.get({
    fileId,
    fields: 'id,name,mimeType,size,trashed,parents,webViewLink,videoMediaMetadata(durationMillis,width,height)',
    supportsAllDrives: true,
  });
  return res.data;
}

/** Finds a sub-folder by exact name under `parentId`, creating it if needed. */
export async function findOrCreateFolder(drive: drive_v3.Drive, name: string, parentId: string) {
  const escaped = name.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const res = await drive.files.list({
    q: `'${parentId}' in parents and name = '${escaped}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
    fields: 'files(id,name)',
    pageSize: 1,
    supportsAllDrives: true,
    includeItemsFromAllDrives: true,
  });
  const found = res.data.files?.[0]?.id;
  return found ?? (await createFolder(drive, name, parentId));
}

export async function renameDriveFile(drive: drive_v3.Drive, fileId: string, name: string) {
  await drive.files.update({ fileId, requestBody: { name }, supportsAllDrives: true });
}

/**
 * Starts a Drive resumable upload session and returns its session URI.
 * The URI stays on the server; the browser sends chunks to our API, which forwards them.
 */
export async function startResumableUpload(args: { name: string; mimeType: string; size: number; folderId: string; description?: string }) {
  const token = await getDriveAccessToken();
  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id,name,mimeType,size,webViewLink,parents',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': args.mimeType,
        'X-Upload-Content-Length': String(args.size),
      },
      body: JSON.stringify({ name: args.name, parents: [args.folderId], mimeType: args.mimeType, description: args.description }),
    },
  );
  const location = res.headers.get('location');
  if (!res.ok || !location) {
    const text = await res.text().catch(() => '');
    throw Object.assign(new Error(`Could not start the Google Drive upload (${res.status}). ${text.slice(0, 300)}`), { status: res.status });
  }
  return location;
}

/** Sends one chunk to a resumable session. Returns the new byte offset, or the finished Drive file. */
export async function putResumableChunk(sessionUri: string, chunk: Uint8Array, start: number, total: number) {
  const end = start + chunk.byteLength - 1;
  const res = await fetch(sessionUri, {
    method: 'PUT',
    headers: { 'Content-Length': String(chunk.byteLength), 'Content-Range': `bytes ${start}-${end}/${total}` },
    body: chunk as unknown as BodyInit,
  });
  if (res.status === 308) {
    const range = res.headers.get('range'); // e.g. "bytes=0-4194303"
    const received = range ? Number(range.split('-')[1]) + 1 : 0;
    return { done: false as const, received };
  }
  if (res.ok) {
    const file = (await res.json()) as { id: string; name: string; mimeType: string; size?: string; webViewLink?: string; parents?: string[] };
    return { done: true as const, received: total, file };
  }
  const text = await res.text().catch(() => '');
  throw Object.assign(new Error(`Google Drive rejected the upload chunk (${res.status}). ${text.slice(0, 300)}`), { status: res.status });
}

export async function cancelResumableUpload(sessionUri: string) {
  await fetch(sessionUri, { method: 'DELETE' }).catch(() => undefined);
}

/**
 * Proxies Drive file bytes as a stream, passing a Range header through so
 * browsers can seek in videos. Nothing is buffered in memory.
 */
export async function fetchDriveMedia(fileId: string, range?: string | null) {
  const token = await getDriveAccessToken();
  const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`, {
    headers: { Authorization: `Bearer ${token}`, ...(range ? { Range: range } : {}) },
  });
  if (!res.ok && res.status !== 206) {
    throw Object.assign(new Error(`Drive returned ${res.status}`), { status: res.status });
  }
  return res;
}

/** Content-Disposition value with an ASCII fallback plus the UTF-8 filename (RFC 6266 / 5987). */
export function attachmentDisposition(filename: string) {
  const ascii = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

/** "Diwali Mega Sale" + PF-0007 + v2 + "image/jpeg" → "Diwali-Mega-Sale_PF-0007_v2.jpg" */
export function downloadFileName(title: string, code: string, version: number, originalName: string, mime: string) {
  const fromName = originalName.match(/\.([A-Za-z0-9]{2,5})$/)?.[1]?.toLowerCase();
  const fromMime: Record<string, string> = {
    'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp',
    'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm',
  };
  // A known type wins over the original name (e.g. a JPEG photo saved as "IMG_4040.PNG" downloads as .jpg).
  const ext = fromMime[mime] ?? fromName ?? 'bin';
  const slug = title.normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').slice(0, 80) || 'asset';
  return `${slug}_${code}_v${version}.${ext}`;
}
