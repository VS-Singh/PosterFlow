'use client';
import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Ban, UploadCloud } from 'lucide-react';
import { Alert, Spinner } from '@/components/ui';
import { toast } from '@/components/Toaster';
import { uploadVideo, UploadCancelled } from '@/lib/video-upload-client';
import { VIDEO_ACCEPT, formatBytes, videoMimeFor } from '@/lib/types';

export function VideoRevisionUpload({ videoId, nextVersion, maxBytes }: { videoId: string; nextVersion: number; maxBytes: number }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const ctrl = useRef<AbortController | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function choose(f: File | undefined) {
    setError(null);
    if (!f) return;
    if (!videoMimeFor(f.name, f.type)) return setError('Please choose an MP4, MOV or WebM video.');
    if (f.size > maxBytes) return setError(`The file is ${formatBytes(f.size)}; the maximum is ${formatBytes(maxBytes)}.`);
    if (preview) URL.revokeObjectURL(preview);
    setFile(f);
    setPreview(URL.createObjectURL(f));
  }

  function reset() {
    if (preview) URL.revokeObjectURL(preview);
    setFile(null);
    setPreview(null);
    setNotes('');
    setProgress(0);
  }

  async function upload() {
    if (!file) return;
    setBusy(true);
    setError(null);
    ctrl.current = new AbortController();
    try {
      await uploadVideo({
        file,
        fields: { videoId, notes },
        onProgress: (f) => setProgress(Math.round(f * 100)),
        signal: ctrl.current.signal,
      });
      toast(`Version ${nextVersion} uploaded. Reviewers can now review it.`);
      reset();
      router.refresh();
    } catch (e) {
      if (e instanceof UploadCancelled) toast('Revision upload cancelled.', 'info');
      else setError((e as Error).message);
    } finally {
      setBusy(false);
      ctrl.current = null;
    }
  }

  return (
    <div className="card p-4">
      <h3 className="font-semibold">Upload revised version (v{nextVersion})</h3>
      <p className="mb-3 text-xs text-gray-500">Reviewers will review the new version. Earlier versions stay in the history.</p>
      {error && <div className="mb-3"><Alert>{error}</Alert></div>}
      {preview && file ? (
        <div className="space-y-2">
          <video src={preview} controls preload="metadata" className="aspect-video w-full rounded-lg bg-gray-900" />
          <p className="truncate text-xs text-gray-500">{file.name} · {formatBytes(file.size)}</p>
          <textarea className="input min-h-[60px]" placeholder="What changed in this version?" value={notes} onChange={(e) => setNotes(e.target.value)} disabled={busy} />
          {busy && (
            <div className="flex items-center gap-2">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-200">
                <div className="h-full bg-gray-900 transition-all" style={{ width: `${progress}%` }} />
              </div>
              <span className="w-16 text-right text-xs tabular-nums text-gray-600">{progress}%</span>
            </div>
          )}
          <div className="flex gap-2">
            <button className="btn-primary flex-1" onClick={upload} disabled={busy}>
              {busy ? <Spinner /> : <UploadCloud className="h-4 w-4" />} {busy ? 'Uploading…' : 'Upload revision'}
            </button>
            {busy ? (
              <button className="btn-secondary text-red-700" onClick={() => ctrl.current?.abort()}>
                <Ban className="h-4 w-4" /> Cancel
              </button>
            ) : (
              <button className="btn-ghost" onClick={reset}>Clear</button>
            )}
          </div>
        </div>
      ) : (
        <button className="btn-secondary w-full border-dashed py-6" onClick={() => input.current?.click()}>
          <UploadCloud className="h-4 w-4" /> Choose revised video
        </button>
      )}
      <input ref={input} type="file" accept={VIDEO_ACCEPT} className="hidden" onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ''; }} />
    </div>
  );
}
