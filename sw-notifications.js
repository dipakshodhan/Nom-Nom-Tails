// Loaded by the app's service worker. Tapping an order-update notification opens the right page,
// reusing an open Nom Nom Tails window when there is one.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL(event.notification.data?.url || '/notifications', self.location.origin).href
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const win = list.find((c) => new URL(c.url).origin === self.location.origin)
      if (win) return win.focus().then((w) => (w && 'navigate' in w ? w.navigate(url) : w))
      return self.clients.openWindow(url)
    }),
  )
})

// Photos used to be kept in a cache called 'images', where some phones held broken copies of
// dish photos (2026-12-11). Photos now live in 'photos'; drop the old one.
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.delete('images'))
})
