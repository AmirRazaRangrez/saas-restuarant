import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Dominal Waiter & KDS',
    short_name: 'Dominal POS',
    description:
      'Waiter Captain Ordering & Live Kitchen Display System (KDS) by Dominal Technology (app.dominal.in).',
    start_url: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#0B1120',
    theme_color: '#E11D48',
    icons: [
      {
        src: '/icons/icon-192x192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'maskable',
      },
      {
        src: '/icons/icon-512x512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
    ],
  };
}
