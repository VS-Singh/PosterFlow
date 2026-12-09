'use client';
import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { UploadCloud } from 'lucide-react';
import { Alert, Spinner } from '@/components/ui';
import { readImageSize, uploadWithProgress } from '@/lib/api-client';
import { MAX_FILE_BYTES, VIDEO_CHUNK_BYTES } from '@/lib/types';
import { detectFileImageMime, type ImageMime } from '@/lib/file-type';
import { uploadVideo } from '@/lib/video-upload-client';

export function RevisionUpload({ posterId, nextVersion }: { posterId: string; nextVersion: number }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [mime, setMime] = useState<ImageMime | null>(null);

  async function choose(f: File | undefined) {
    setError(null);
    setSuccess(false);
    if (!f) return;
    const mime = await detectFileImageMime(f);
    if (!mime) return setError(`“${f.name}” is not a PNG, JPG/JPEG or WEBP image.`);
    setMime(mime);
    if (f.size > MAX_FILE_BYTES) return setError(`The file is larger than ${MAX_FILE_BYTES / 1048576} MB.`);
    if (preview) URL.revokeObjectURL(preview);
    setFile(f);
    setPreview(URL.createObjectURL(f));
  }

  async function upload() {
    if (!file) return;
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.set('file', file);
    form.set('notes', notes);
    const size = await readImageSize(file);
    if (size) {
      form.set('width', String(size.width));
      form.set('height', String(size.height));
    }
    try {
      if (file.size > VIDEO_CHUNK_BYTES) {
        // Large file: chunked upload (single requests are capped at 4.5 MB on Vercel).
        await uploadVideo({
          file,
          initUrl: '/api/posters/uploads',
          mimeType: mime ?? undefined,
          fields: { posterId, notes },
          completeExtra: { width: size?.width, height: size?.height },
          onProgress: (f) => setProgress(Math.round(f * 100)),
          signal: new AbortController().signal,
        });
      } else {
        await uploadWithProgress(`/api/posters/${posterId}/versions`, form, setProgress);
      }
      setSuccess(true);
      setFile(null);
      setPreview(null);
      setNotes('');
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      setProgress(0);
    }
  }

  return (
    <div className="card p-4">
      <h3 className="font-semibold">Upload revised version (v{nextVersion})</h3>
      <p className="mb-3 text-xs text-gray-500">Reviewers will review the new version. Earlier versions stay in the history.</p>
      {success && <div className="mb-3"><Alert tone="success">Revision uploaded to Google Drive. Reviewers can now review it.</Alert></div>}
      {error && <div className="mb-3"><Alert>{error}</Alert></div>}
      {preview ? (
        <div className="flex gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={preview} alt="" className="aspect-[4/5] w-20 rounded-lg border object-cover" />
          <div className="flex-1 space-y-2">
            <textarea className="input min-h-[60px]" placeholder="What changed in this version?" value={notes} onChange={(e) => setNotes(e.target.value)} disabled={busy} />
            {busy && (
              <div className="h-1.5 overflow-hidden rounded-full bg-gray-200">
                <div className="h-full bg-gray-900 transition-all" style={{ width: `${progress}%` }} />
              </div>
            )}
            <div className="flex gap-2">
              <button className="btn-primary flex-1" onClick={upload} disabled={busy}>
                {busy ? <Spinner /> : <UploadCloud className="h-4 w-4" />} {busy ? (progress < 90 ? `Uploading ${progress}%` : 'Saving to Drive…') : 'Upload revision'}
              </button>
              <button className="btn-ghost" disabled={busy} onClick={() => { setFile(null); setPreview(null); }}>Cancel</button>
            </div>
          </div>
        </div>
      ) : (
        <button className="btn-secondary w-full border-dashed py-6" onClick={() => input.current?.click()}>
          <UploadCloud className="h-4 w-4" /> Choose revised poster
        </button>
      )}
      <input ref={input} type="file" accept=".png,.jpg,.jpeg,.webp" className="hidden" onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ''; }} />
    </div>
  );
}
