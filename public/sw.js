self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

// Keep network live for POS billing, Waiter KOTs, KDS, and Supabase Realtime
self.addEventListener('fetch', () => {});
