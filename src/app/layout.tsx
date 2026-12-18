import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL('https://resto.dominal.in'),
  title: 'Dominal Cloud POS · Dominal Technology',
  description:
    'Multi-tenant Restaurant POS, Table Management, Waiter PWA, and Kitchen Display System (KDS) by Dominal Technology (dominal.in).',
  applicationName: 'Dominal POS',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Dominal POS',
  },
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-[#F5F6FA] text-slate-900 selection:bg-rose-500/15 selection:text-rose-900">
        {children}
      </body>
    </html>
  );
}
