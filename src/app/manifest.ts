import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Dominal Waiter & KDS',
    short_name: 'Dominal POS',
    description:
      'Waiter Captain Ordering & Live Kitchen Display System (KDS) by Dominal Technology (app.dominal.in).',
    start_url: '/waiter',
    display: 'standalone',
    orientation: 'any',
    background_color: '#faf9f6',
    theme_color: '#b87c14',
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
