/* The schedule app (יומן) that lived at this address was removed. Browsers that opened it
   still hold its service worker, and keep checking this file for updates.
   This version is that update: it deletes the old app's caches, unregisters
   itself and reloads any open page from the network, so nothing of the old
   app survives on the device. Keep it until every device that had the old
   app has opened the page once. The project site itself has no service worker. */
const OLD_CACHE_PREFIXES = ['yoman-'];

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    // other sites under the same github.io address share this cache storage,
    // so only the removed app's caches are deleted
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(key => OLD_CACHE_PREFIXES.some(prefix => key.startsWith(prefix)))
      .map(key => caches.delete(key)));
    await self.registration.unregister();
    const windows = await self.clients.matchAll({ type: 'window' });
    for (const client of windows) client.navigate(client.url).catch(() => {});
  })());
});
