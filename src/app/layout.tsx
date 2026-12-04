import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'GetSetFix PosterFlow', template: '%s · GetSetFix PosterFlow' },
  description: 'GetSetFix content portal: upload, review and approve posters and videos.',
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#112444' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen font-sans">{children}</body>
    </html>
  );
}
