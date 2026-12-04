import 'server-only';
import type { drive_v3 } from 'googleapis';
import { ApiError } from './auth';
import { createAdminClient } from './supabase/server';
import { getDriveFileMeta, renameDriveFile } from './drive';
import { logActivity } from './workflow';
import type { Profile } from './types';

interface Session {
  id: string;
  file_name: string;
  mime_type: string;
  total_bytes: number;
  drive_folder_id: string;
  metadata: Record<string, string>;
}

const dim = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 && n < 100000 ? Math.round(n) : null;
};

/**
 * Registers a poster whose file arrived through the chunked upload path.
 * Mirrors POST /api/posters (new) and POST /api/posters/[id]/versions (revision).
 */
export async function completePosterUpload(
  profile: Profile,
  s: Session,
  file: { id: string; webViewLink?: string | null },
  drive: drive_v3.Drive,
  body: { width?: unknown; height?: unknown },
) {
  const db = createAdminClient();
  const md = s.metadata;
  const width = dim(body.width);
  const height = dim(body.height);

  if (md.posterId) {
    const { data: poster } = await db.from('posters').select('*').eq('id', md.posterId).maybeSingle();
    if (!poster) throw new ApiError(404, 'Poster not found.');
    const versionNumber = poster.current_version + 1;
    const { data: version, error } = await db
      .from('poster_versions')
      .insert({
        poster_id: poster.id,
        version_number: versionNumber,
        file_name: s.file_name,
        mime_type: s.mime_type,
        size_bytes: s.total_bytes,
        width,
        height,
        drive_file_id: file.id,
        drive_web_view_link: file.webViewLink ?? null,
        notes: md.notes ?? '',
        uploaded_by: profile.id,
      })
      .select()
      .single();
    if (error) throw new Error(error.message);
    await db.from('posters').update({ current_version: versionNumber, status: 'under_review' }).eq('id', poster.id);
    await logActivity({ actorId: profile.id, action: 'poster.revised', entityType: 'poster_version', entityId: version.id, posterId: poster.id, details: { version: versionNumber, drive_file_id: file.id } });
    return { posterId: poster.id, code: poster.code as string, version: versionNumber };
  }

  const { data: poster, error } = await db
    .from('posters')
    .insert({
      title: md.title,
      description: md.description ?? '',
      campaign: md.campaign ?? '',
      platform: md.platform,
      caption: md.caption ?? '',
      hashtags: md.hashtags ?? '',
      designer_id: profile.id,
      status: 'new',
      current_version: 1,
      drive_folder_id: s.drive_folder_id,
    })
    .select()
    .single();
  if (error || !poster) throw new Error(error?.message ?? 'Could not create the poster record.');
  const { error: vErr } = await db.from('poster_versions').insert({
    poster_id: poster.id,
    version_number: 1,
    file_name: s.file_name,
    mime_type: s.mime_type,
    size_bytes: s.total_bytes,
    width,
    height,
    drive_file_id: file.id,
    drive_web_view_link: file.webViewLink ?? null,
    uploaded_by: profile.id,
  });
  if (vErr) {
    await db.from('posters').delete().eq('id', poster.id);
    throw new Error(vErr.message);
  }
  try {
    await renameDriveFile(drive, s.drive_folder_id, `${poster.code} – ${poster.title}`.slice(0, 200));
  } catch {
    /* cosmetic only */
  }
  await logActivity({ actorId: profile.id, action: 'poster.uploaded', entityType: 'poster', entityId: poster.id, posterId: poster.id, details: { title: poster.title, code: poster.code, drive_file_id: file.id } });
  return { posterId: poster.id, code: poster.code as string, version: 1 };
}

interface CarouselRow {
  id: string;
  total_bytes: number;
  received_bytes: number;
  drive_folder_id: string;
  file_name: string;
  mime_type: string;
  drive_file: { id: string; webViewLink?: string | null } | null;
  metadata: Record<string, unknown>;
}

/**
 * Creates ONE post from the finished slide sessions of a carousel.
 * Every slide is checked in Google Drive (size and folder) before anything is saved.
 * If saving fails, the post is removed and the temporary folder is moved to Drive's trash.
 */
export async function completeCarouselPost(profile: Profile, rows: CarouselRow[], drive: drive_v3.Drive, body: { width?: unknown; height?: unknown }) {
  const db = createAdminClient();
  const sorted = [...rows].sort((a, b) => Number(a.metadata.slide) - Number(b.metadata.slide));
  const md = sorted[0].metadata as Record<string, string | number>;
  const folderId = sorted[0].drive_folder_id;

  // Verify every slide is in Drive with the expected size and inside the carousel folder.
  const files: { id: string; webViewLink: string | null; name: string; mime: string; size: number }[] = [];
  for (const r of sorted) {
    if (!r.drive_file?.id) throw new ApiError(409, `Slide ${r.metadata.slide} has not finished uploading yet.`);
    if (Number(r.received_bytes) !== Number(r.total_bytes)) throw new ApiError(409, `Slide ${r.metadata.slide} is incomplete. Please upload again.`);
    const meta = await getDriveFileMeta(drive, r.drive_file.id);
    if (Number(meta.size) !== Number(r.total_bytes)) throw new ApiError(502, `Slide ${r.metadata.slide} differs in size from what was uploaded. Please upload again.`);
    if (!meta.parents?.includes(folderId)) throw new ApiError(502, `Slide ${r.metadata.slide} is not in the expected Drive folder.`);
    files.push({ id: meta.id!, webViewLink: meta.webViewLink ?? null, name: r.file_name, mime: r.mime_type, size: Number(r.total_bytes) });
  }

  const width = dim(body.width);
  const height = dim(body.height);
  const { data: poster, error } = await db
    .from('posters')
    .insert({
      title: String(md.title),
      description: String(md.description ?? ''),
      campaign: String(md.campaign ?? ''),
      platform: String(md.platform),
      caption: String(md.caption ?? ''),
      hashtags: String(md.hashtags ?? ''),
      designer_id: profile.id,
      status: 'new',
      current_version: 1,
      drive_folder_id: folderId,
    })
    .select()
    .single();
  if (error || !poster) throw new Error(error?.message ?? 'Could not create the post.');

  try {
    const first = files[0];
    const { data: version, error: vErr } = await db
      .from('poster_versions')
      .insert({
        poster_id: poster.id,
        version_number: 1,
        file_name: first.name,
        mime_type: first.mime,
        size_bytes: first.size,
        width,
        height,
        drive_file_id: first.id,
        drive_web_view_link: first.webViewLink,
        uploaded_by: profile.id,
      })
      .select()
      .single();
    if (vErr) throw new Error(vErr.message);

    const slideRows = files.map((f, i) => ({
      poster_id: poster.id,
      version_id: version.id,
      slide_number: i + 1,
      file_name: f.name,
      mime_type: f.mime,
      size_bytes: f.size,
      width: i === 0 ? width : null,
      height: i === 0 ? height : null,
      drive_file_id: f.id,
      drive_web_view_link: f.webViewLink,
    }));
    const { error: sErr } = await db.from('poster_slides').insert(slideRows);
    if (sErr) throw new Error(sErr.message);
  } catch (e) {
    await db.from('posters').delete().eq('id', poster.id);
    try {
      await drive.files.update({ fileId: folderId, requestBody: { trashed: true }, supportsAllDrives: true });
    } catch {
      /* best effort */
    }
    throw e;
  }

  await db.from('video_upload_sessions').delete().in('id', rows.map((r) => r.id));
  try {
    await renameDriveFile(drive, folderId, `${poster.code} – ${poster.title} (carousel)`.slice(0, 200));
  } catch {
    /* cosmetic only */
  }
  await logActivity({
    actorId: profile.id,
    action: 'poster.uploaded',
    entityType: 'poster',
    entityId: poster.id,
    posterId: poster.id,
    details: { title: poster.title, code: poster.code, slides: files.length, drive_file_id: files[0].id },
  });
  return { posterId: poster.id as string, code: poster.code as string, version: 1, slides: files.length };
}
