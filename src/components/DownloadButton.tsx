'use client';
import { useState } from 'react';
import { Download } from 'lucide-react';
import { Spinner, cx } from './ui';
import { toast } from './Toaster';

function filenameFrom(res: Response, fallback: string) {
  const cd = res.headers.get('content-disposition') ?? '';
  const star = cd.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  if (star) return decodeURIComponent(star);
  return cd.match(/filename="([^"]+)"/i)?.[1] ?? fallback;
}

function save(href: string, filename?: string) {
  const a = document.createElement('a');
  a.href = href;
  if (filename) a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/**
 * Downloads an original file through an authenticated API route.
 *  - mode "blob"   (posters): fetches the file, so success/failure is known exactly.
 *  - mode "stream" (videos):  asks the server to verify the file first (?check=1), then lets the
 *    browser stream the download directly so large videos are never held in memory.
 */
export function DownloadButton({
  url,
  label = 'Download',
  mode = 'blob',
  variant = 'secondary',
  iconOnly = false,
  className,
}: {
  url: string;
  label?: string;
  mode?: 'blob' | 'stream';
  variant?: 'secondary' | 'ghost' | 'primary';
  iconOnly?: boolean;
  className?: string;
}) {
  const [busy, setBusy] = useState(false);

  async function run(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (busy) return;
    setBusy(true);
    try {
      if (mode === 'stream') {
        const sep = url.includes('?') ? '&' : '?';
        const res = await fetch(`${url}${sep}check=1`, { cache: 'no-store' });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `Download failed (${res.status}).`);
        save(url);
        toast(`Download started: ${data.filename ?? 'original file'}`);
      } else {
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.error || `Download failed (${res.status}).`);
        }
        const blob = await res.blob();
        const name = filenameFrom(res, 'poster');
        const href = URL.createObjectURL(blob);
        save(href, name);
        setTimeout(() => URL.revokeObjectURL(href), 10_000);
        toast(`Downloaded ${name}`);
      }
    } catch (err) {
      const message = err instanceof TypeError ? 'Network error: could not reach the server.' : (err as Error).message;
      toast(message, 'error');
    } finally {
      setBusy(false);
    }
  }

  const base = variant === 'primary' ? 'btn-primary' : variant === 'ghost' ? 'btn-ghost' : 'btn-secondary';
  return (
    <button
      type="button"
      onClick={run}
      disabled={busy}
      className={cx(base, iconOnly && 'p-2', className)}
      title={iconOnly ? label : undefined}
      aria-label={label}
      aria-busy={busy}
    >
      {busy ? <Spinner /> : <Download className="h-4 w-4" />}
      {!iconOnly && <span>{busy ? 'Downloading…' : label}</span>}
    </button>
  );
}
