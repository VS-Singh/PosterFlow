'use client';
import { useState } from 'react';
import { cx } from './ui';

/**
 * Shows a small image at once (usually already cached by the gallery), then fades the sharper
 * image in over it when it has loaded – no blank frame, no flicker, no layout shift.
 * The box has a fixed size from its className, so the page doesn't jump while loading.
 * If the sharp image fails, `fallback` (e.g. the original file) is tried once.
 */
export function ProgressiveImage({
  low,
  high,
  fallback,
  alt,
  className,
  style,
  imgClassName = 'object-contain',
}: {
  low: string;
  high: string;
  fallback?: string;
  alt: string;
  className?: string;
  style?: React.CSSProperties;
  imgClassName?: string;
}) {
  // Tracked per URL, so switching slides/versions starts from the small image again by itself.
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const [fallbackFor, setFallbackFor] = useState<string | null>(null);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const src = fallback && fallbackFor === high ? fallback : high;
  const loaded = loadedUrl === src;
  const failed = failedUrl === src;

  return (
    <div className={cx('relative overflow-hidden', className)} style={style}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={low}
        alt=""
        aria-hidden
        decoding="async"
        className={cx('absolute inset-0 h-full w-full transition-opacity duration-300', imgClassName, loaded ? 'opacity-0' : 'opacity-100')}
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        key={src}
        src={src}
        alt={alt}
        decoding="async"
        // An image already in the browser cache can finish before onLoad is attached.
        ref={(el) => {
          if (el && el.complete && el.naturalWidth > 0 && loadedUrl !== src) setLoadedUrl(src);
        }}
        onLoad={() => setLoadedUrl(src)}
        onError={() => (fallback && src !== fallback ? setFallbackFor(high) : setFailedUrl(src))}
        className={cx('absolute inset-0 h-full w-full transition-opacity duration-300', imgClassName, loaded ? 'opacity-100' : 'opacity-0')}
      />
      {!loaded && !failed && (
        <span className="pointer-events-none absolute bottom-2 right-2 h-1 w-10 overflow-hidden rounded-full bg-white/60" aria-hidden>
          <span className="block h-full w-1/2 animate-pulse rounded-full bg-navy-900/60" />
        </span>
      )}
      {failed && <span className="absolute bottom-2 left-2 rounded bg-white/90 px-2 py-0.5 text-xs text-slate-600">Couldn’t load the sharper image.</span>}
    </div>
  );
}
