// Receives a bank statement shared from another app on Android and hands it to the
// import page. The file is kept on this device and is never sent to the server.
// Nothing else is cached, so pages are always up to date.
const CACHE = 'unibudget-shared-file';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'POST' || url.origin !== self.location.origin || url.pathname !== '/share-statement') return;
  event.respondWith(
    (async () => {
      const file = (await event.request.formData()).get('statement');
      if (file instanceof File) {
        const cache = await caches.open(CACHE);
        await cache.put(
          '/shared-file',
          new Response(file, {
            headers: { 'X-Shared-At': String(Date.now()), 'X-File-Name': encodeURIComponent(file.name) },
          }),
        );
      }
      return Response.redirect('/transactions/import', 303);
    })(),
  );
});
