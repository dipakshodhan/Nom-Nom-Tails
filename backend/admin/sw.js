// Service worker for the installable admin app.
// The app shell (HTML, CSS, JS, icons) is served network-first, so a new version shows up on the next
// open, with the cached copy as a fallback when the phone is offline. API calls are never cached:
// orders and payments must always be live.
const CACHE = 'nnt-admin-v46'
const SHELL = [
  './',
  'index.html',
  'admin.css',
  'admin.js',
  'lib.js',
  'views/today.js',
  'views/orders.js',
  'views/kitchen.js',
  'views/deliveries.js',
  'views/payments.js',
  'views/subscriptions.js',
  'views/customers.js',
  'views/sales.js',
  'views/coupons.js',
  'views/setup.js',
  'views/staff.js',
  'views/books-lib.js',
  'views/stock.js',
  'views/purchases.js',
  'views/accounts.js',
  'views/business.js',
  'views/invoices.js',
  'views/gateway.js',
  'views/notifications.js',
  'views/cf-lib.js',
  'views/simple.js',
  'views/runners.js',
  'views/staff-lang.js',
  'fx.js',
  'sound.js',
  'views/cf-ops.js',
  'views/cf-calendar.js',
  'views/cf-new-month.js',
  'views/cf-feeders.js',
  'views/cf-money.js',
  'views/cf-setup.js',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-paw-orange.svg',
  'icons/logo-horizontal-brown.svg',
]

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

// Tapping a phone notification opens (or focuses) the admin app.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const hash = event.notification.data?.hash || '#/today'
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const win = list.find((c) => new URL(c.url).pathname.startsWith('/admin'))
      if (win) return win.focus().then((w) => w?.navigate?.(`/admin/${hash}`))
      return self.clients.openWindow(`/admin/${hash}`)
    }),
  )
})

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith('/admin/')) return
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone()
          caches.open(CACHE).then((c) => c.put(event.request, copy))
        }
        return res
      })
      .catch(() => caches.match(event.request, { ignoreSearch: true }).then((hit) => hit || caches.match('index.html'))),
  )
})
