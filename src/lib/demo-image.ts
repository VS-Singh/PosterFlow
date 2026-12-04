// Generates placeholder poster artwork for demo data (no Google Drive needed).
const PALETTES = [
  ['#4f46e5', '#a855f7', '#fde68a'],
  ['#0ea5e9', '#22d3ee', '#ffffff'],
  ['#f97316', '#ef4444', '#fff7ed'],
  ['#10b981', '#065f46', '#ecfdf5'],
  ['#111827', '#4b5563', '#facc15'],
  ['#db2777', '#f472b6', '#fdf2f8'],
  ['#2563eb', '#1e3a8a', '#bfdbfe'],
  ['#7c3aed', '#c026d3', '#fef3c7'],
];

function esc(s: string) {
  return s.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export function demoPosterSvg(seed: string, title: string, subtitle: string): string {
  const n = [...seed].reduce((a, c) => a + c.charCodeAt(0), 0);
  const [a, b, ink] = PALETTES[n % PALETTES.length];
  const words = title.split(' ');
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length > 14) {
      if (line) lines.push(line);
      line = w;
    } else line = (line + ' ' + w).trim();
  }
  if (line) lines.push(line);
  const text = lines
    .slice(0, 4)
    .map((l, i) => `<text x="80" y="${720 + i * 110}" font-size="96" font-weight="800" fill="${ink}">${esc(l)}</text>`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>
  <rect width="1080" height="1350" fill="url(#g)"/>
  <circle cx="${780 + (n % 120)}" cy="${300 + (n % 80)}" r="260" fill="${ink}" opacity="0.18"/>
  <circle cx="${200 + (n % 90)}" cy="260" r="120" fill="#ffffff" opacity="0.12"/>
  <g font-family="Inter, Segoe UI, Arial, sans-serif">
    <text x="80" y="140" font-size="36" font-weight="700" fill="${ink}" opacity="0.9" letter-spacing="6">${esc(subtitle.toUpperCase())}</text>
    ${text}
    <rect x="80" y="1170" width="300" height="80" rx="40" fill="${ink}"/>
    <text x="230" y="1222" font-size="34" font-weight="700" fill="${a}" text-anchor="middle">Learn more</text>
    <text x="1000" y="1222" font-size="28" fill="${ink}" opacity="0.7" text-anchor="end">DEMO ARTWORK</text>
  </g>
</svg>`;
}
