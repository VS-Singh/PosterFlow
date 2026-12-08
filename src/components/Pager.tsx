import Link from 'next/link';

/**
 * Previous / next links for server-rendered galleries. Keeps every current filter in
 * the URL and only changes ?page=, so filtered results page correctly and links can be shared.
 */
export function Pager({
  basePath,
  params,
  page,
  pages,
  total,
  noun,
}: {
  basePath: string;
  params: Record<string, string | string[] | undefined>;
  page: number;
  pages: number;
  total: number;
  noun: string;
}) {
  if (pages <= 1) return null;
  const href = (p: number) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (k === 'page' || v === undefined) continue;
      for (const one of Array.isArray(v) ? v : [v]) if (one) q.append(k, one);
    }
    if (p > 1) q.set('page', String(p));
    const s = q.toString();
    return s ? `${basePath}?${s}` : basePath;
  };
  return (
    <nav className="mt-6 flex flex-wrap items-center justify-center gap-3 text-sm" aria-label={`${noun} pages`}>
      {page > 1 ? (
        <Link href={href(page - 1)} className="btn-secondary px-3 py-1.5" scroll>← Previous</Link>
      ) : (
        <span className="btn-secondary pointer-events-none px-3 py-1.5 opacity-50" aria-disabled>← Previous</span>
      )}
      <span className="text-slate-600">
        Page <strong className="text-navy-950">{page}</strong> of {pages} · {total} {noun}
      </span>
      {page < pages ? (
        <Link href={href(page + 1)} className="btn-secondary px-3 py-1.5" scroll>Next →</Link>
      ) : (
        <span className="btn-secondary pointer-events-none px-3 py-1.5 opacity-50" aria-disabled>Next →</span>
      )}
    </nav>
  );
}
