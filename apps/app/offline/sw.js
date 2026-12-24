/**
 * Service worker: makes the app open without a connection (docs/adr/0021).
 *
 * The build fills in the file list (offline/plugin.ts). All files of one
 * version are kept together, so an old page never gets new code: a new
 * version is downloaded beside the old one and takes over only when the
 * reader presses "Update", or when the app is next started from cold.
 * Books are not here; they are in the app's own storage.
 */
const FILES = self.__FILES__;
const CACHE = `reader-${self.__VERSION__}`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await Promise.all(
        FILES.map(async (file) => {
          // Files in assets/ have their content's hash in their name: one we
          // already have is the same, so it is not downloaded again.
          const known = file.startsWith('assets/') ? await caches.match(file, { ignoreVary: true }) : undefined;
          const response = known ?? (await fetch(file, { cache: file.startsWith('assets/') ? 'default' : 'reload' }));
          if (!response.ok) throw new Error(`${file}: ${response.status}`);
          await cache.put(file, response);
        }),
      );
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) if (name.startsWith('reader-') && name !== CACHE) await caches.delete(name);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'update') void self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      // ignoreVary: some servers vary by Origin, which a script tag sends and our download did not.
      const kept = await cache.match(request.mode === 'navigate' ? 'index.html' : request, { ignoreSearch: true, ignoreVary: true });
      return kept ?? fetch(request);
    })(),
  );
});
