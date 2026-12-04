import { NextResponse } from 'next/server';
import { handleApi, ApiError } from '@/lib/auth';
import { requirePermission, canActOnContent } from '@/lib/access';
import { createAdminClient } from '@/lib/supabase/server';
import { getDrive, createFolder, uploadToDrive, DriveNotReadyError, driveErrorMessage } from '@/lib/drive';
import { readImageFile, intOrNull, str } from '@/lib/uploads';
import { logActivity } from '@/lib/workflow';

export const runtime = 'nodejs';
export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string }> };

/** Upload a revised version. Reviews restart on the new version. */
export const POST = handleApi(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const { profile } = await requirePermission('upload_posters');
  const db = createAdminClient();

  const { data: poster } = await db.from('posters').select('*').eq('id', id).maybeSingle();
  if (!poster) throw new ApiError(404, 'Poster not found.');
  if (!canActOnContent(profile, poster.designer_id)) {
    throw new ApiError(403, 'Only the poster’s designer can upload a revision.');
  }
  if (poster.status === 'published') throw new ApiError(409, 'This poster is already published and cannot be revised.');
  if (poster.status === 'rejected') throw new ApiError(409, 'This poster was rejected by the manager. Upload it as a new poster instead.');
  if (poster.status === 'final_four') {
    throw new ApiError(409, 'This poster is in the Final Four. Ask the manager to remove it before uploading a revision.');
  }

  const form = await req.formData();
  const { buffer, mime, name } = await readImageFile(form.get('file'));

  let ctx;
  try {
    ctx = await getDrive();
  } catch (e) {
    if (e instanceof DriveNotReadyError) throw new ApiError(503, e.message);
    throw e;
  }

  const nextVersion = poster.current_version + 1;
  try {
    let folderId: string = poster.drive_folder_id;
    if (!folderId) {
      folderId = await createFolder(ctx.drive, `${poster.code} – ${poster.title}`.slice(0, 200), ctx.settings.folder_id!);
      await db.from('posters').update({ drive_folder_id: folderId }).eq('id', poster.id);
    }
    const up = await uploadToDrive(ctx.drive, {
      folderId,
      name: `v${nextVersion}_${name}`,
      mimeType: mime,
      data: buffer,
      description: `${poster.code} · revision ${nextVersion} · ${profile.full_name}`,
    });
    const { data: version, error } = await db
      .from('poster_versions')
      .insert({
        poster_id: poster.id,
        version_number: nextVersion,
        file_name: name,
        mime_type: mime,
        size_bytes: buffer.length,
        width: intOrNull(form.get('width')),
        height: intOrNull(form.get('height')),
        drive_file_id: up.id,
        drive_web_view_link: up.webViewLink,
        notes: str(form.get('notes'), 2000),
        uploaded_by: profile.id,
      })
      .select()
      .single();
    if (error) throw new Error(error.message);
    await db.from('posters').update({ current_version: nextVersion, status: 'under_review' }).eq('id', poster.id);
    await logActivity({
      actorId: profile.id,
      action: 'poster.revised',
      entityType: 'poster_version',
      entityId: version.id,
      posterId: poster.id,
      details: { version: nextVersion, drive_file_id: up.id },
    });
    return NextResponse.json({ version }, { status: 201 });
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(502, `Upload to Google Drive failed: ${driveErrorMessage(e)}`);
  }
});
