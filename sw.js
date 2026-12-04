// Kill switch for the old nomnomtails.com app. It clears the old cached app,
// removes itself, and reloads open pages so they get redirected to nomnomtails.in.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => caches.delete(k)));
    await self.registration.unregister();
    const clients = await self.clients.matchAll({ type: 'window' });
    for (const c of clients) {
      try { c.navigate(c.url); } catch (e) { /* ignore */ }
    }
  })());
});
self.addEventListener('fetch', () => { /* network only */ });
