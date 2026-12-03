import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Job Hunter Agent · Thania Boubenider',
  description: 'Twice-daily job search, Gemini fit grading and approved applications.',
  icons: { icon: '/icon.svg' },
};
export const viewport: Viewport = { themeColor: '#070814', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="orbs" aria-hidden><span /><span /><span /></div>
        {children}
      </body>
    </html>
  );
}
