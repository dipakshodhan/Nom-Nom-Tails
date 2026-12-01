// Nom Nom Tails admin app. Plain JavaScript modules talking to this same API under /api/admin.
// Pages live in views/*.js; lib.js has the shared helpers.
import { $, $$, esc, getToken, icon, setRerender, setToken, toast, whenSignedOut } from './lib.js'
import { today } from './views/today.js'
import { orders } from './views/orders.js'
import { kitchen } from './views/kitchen.js'
import { deliveries } from './views/deliveries.js'
import { payments } from './views/payments.js'
import { subscriptions } from './views/subscriptions.js'
import { customers, customer } from './views/customers.js'
import { sales } from './views/sales.js'
import { coupons } from './views/coupons.js'
import { products, plans, pincodes, campaigns, announce, exportCsv } from './views/setup.js'

/** Every page. tab: shown in the phone's bottom bar. */
const PAGES = [
  { id: 'today', label: 'Today', icon: 'home', group: 'Daily', tab: true, render: today },
  { id: 'orders', label: 'Orders', icon: 'orders', group: 'Daily', tab: true, render: orders },
  { id: 'kitchen', label: 'Kitchen', icon: 'bowl', group: 'Daily', tab: true, render: kitchen },
  { id: 'deliveries', label: 'Deliveries', icon: 'truck', group: 'Daily', tab: true, render: deliveries },
  { id: 'payments', label: 'Payments', icon: 'card', group: 'Daily', render: payments },
  { id: 'subscriptions', label: 'Subscriptions', icon: 'calendar', group: 'Customers', render: subscriptions },
  { id: 'customers', label: 'Customers', icon: 'users', group: 'Customers', render: customers },
  { id: 'sales', label: 'Sales', icon: 'chart', group: 'Grow', render: sales },
  { id: 'coupons', label: 'Coupons & referrals', short: 'Coupons', icon: 'tag', group: 'Grow', render: coupons },
  { id: 'campaigns', label: 'Kindness', icon: 'heart', group: 'Grow', render: campaigns },
  { id: 'announce', label: 'Announce', icon: 'bell', group: 'Grow', render: announce },
  { id: 'products', label: 'Dishes', icon: 'box', group: 'Menu & setup', render: products },
  { id: 'plans', label: 'Meal plans', icon: 'layers', group: 'Menu & setup', render: plans },
  { id: 'areas', label: 'Delivery areas', short: 'Areas', icon: 'pin', group: 'Menu & setup', render: pincodes },
  { id: 'export', label: 'Export CSV', short: 'Export', icon: 'download', group: 'Menu & setup', render: exportCsv },
]
// Hidden routes reached from other pages.
const HIDDEN = { customer: { parent: 'customers', render: customer } }
// Names used by the old admin page, so a saved tab still opens the right place.
const OLD = { dashboard: 'today', users: 'customers', subs: 'subscriptions', pincodes: 'areas', notify: 'announce' }

// ---- Navigation ----

function buildNav() {
  const groups = [...new Set(PAGES.map((p) => p.group))]
  $('#side-nav').innerHTML = groups
    .map((g) => `<p class="nav-group">${esc(g)}</p>` + PAGES.filter((p) => p.group === g).map((p) => `<a href="#/${p.id}" data-page="${p.id}">${icon(p.icon)}<span>${esc(p.label)}</span></a>`).join(''))
    .join('')
  $('#tabbar').innerHTML =
    PAGES.filter((p) => p.tab).map((p) => `<a href="#/${p.id}" data-page="${p.id}">${icon(p.icon)}<span>${esc(p.short || p.label)}</span></a>`).join('') +
    `<button id="more-btn" type="button" aria-haspopup="dialog">${icon('more')}<span>More</span></button>`
  $('#more-grid').innerHTML =
    groups
      .map((g) => {
        const items = PAGES.filter((p) => p.group === g && !p.tab)
        return items.length
          ? `<p class="nav-group">${esc(g)}</p><div class="more-items">${items.map((p) => `<a href="#/${p.id}" data-page="${p.id}">${icon(p.icon)}<span>${esc(p.short || p.label)}</span></a>`).join('')}</div>`
          : ''
      })
      .join('') +
    `<div class="more-foot"><button id="install-more" class="install-btn" hidden>${icon('install')} Install app</button>
      <button id="logout-more" class="ghost">${icon('logout')} Sign out</button></div>`
  $('#more-btn').onclick = () => $('#more').showModal()
  $('#more').addEventListener('click', (e) => {
    if (e.target.id === 'more' || e.target.closest('a')) $('#more').close()
  })
  $('#logout-more').onclick = signOut
  $$('.install-btn').forEach((b) => (b.onclick = install))
}

function route() {
  const [name = 'today', ...rest] = location.hash.replace(/^#\/?/, '').split('/')
  const id = OLD[name] || name
  if (HIDDEN[id]) return { id: HIDDEN[id].parent, render: HIDDEN[id].render, args: rest.map(decodeURIComponent) }
  const page = PAGES.find((p) => p.id === id) || PAGES[0]
  return { id: page.id, render: page.render, args: rest.map(decodeURIComponent) }
}

let renderId = 0
async function render() {
  const { id, render: fn, args } = route()
  $$('[data-page]').forEach((a) => a.classList.toggle('active', a.dataset.page === id))
  $('#more-btn')?.classList.toggle('active', !PAGES.find((p) => p.id === id)?.tab)
  const mine = ++renderId
  const view = $('#view')
  if (!view.dataset.page || view.dataset.page !== location.hash) view.innerHTML = '<div class="loading" aria-label="Loading"><span></span><span></span><span></span></div>'
  try {
    await fn(...args)
    if (mine === renderId) view.dataset.page = location.hash
  } catch (err) {
    if (mine === renderId) view.innerHTML = `<div class="card error-card">${icon('alert')}<p>${esc(err.message)}</p><button id="retry" class="ghost">Try again</button></div>`
    $('#retry')?.addEventListener('click', render)
  }
}
setRerender(render)

window.addEventListener('hashchange', () => {
  $('#view').dataset.page = ''
  render()
  window.scrollTo(0, 0)
})

// ---- Sign in ----

function signOut() {
  setToken('')
  $('#app').hidden = true
  $('#login').hidden = false
  $('#more').open && $('#more').close()
}
whenSignedOut(signOut)

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault()
  const f = new FormData(e.target)
  $('#login-error').textContent = ''
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: f.get('email'), password: f.get('password') }),
    })
    const json = await res.json()
    if (!res.ok) throw new Error(json.error?.message || 'Sign in failed')
    if (json.data.user.role !== 'ADMIN') throw new Error('This account is not an admin.')
    setToken(json.data.token)
    start()
  } catch (err) {
    $('#login-error').textContent = err.message
  }
})
$('#logout').addEventListener('click', signOut)

function start() {
  $('#login').hidden = true
  $('#app').hidden = false
  if (!location.hash) {
    let saved = ''
    try { saved = localStorage.getItem('nnt_admin_tab') || '' } catch {}
    history.replaceState(null, '', `#/${OLD[saved] || saved || 'today'}`)
  }
  render()
}

// ---- Install as an app ----

let installEvent = null
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true
const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream

function showInstall(show) {
  $$('.install-btn').forEach((b) => (b.hidden = !show))
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  installEvent = e
  showInstall(true)
})
window.addEventListener('appinstalled', () => {
  installEvent = null
  showInstall(false)
  toast('Installed. Open "NNT Admin" from your home screen.')
})

async function install() {
  if (installEvent) {
    installEvent.prompt()
    await installEvent.userChoice.catch(() => null)
    installEvent = null
    showInstall(false)
    return
  }
  if (isIos) toast('In Safari, tap Share, then "Add to Home Screen".')
  else toast('Open your browser menu and choose "Install app" or "Add to Home screen".')
}

// iPhones never fire beforeinstallprompt, so offer the instructions there.
if (isIos && !isStandalone()) showInstall(true)

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js', { scope: './' }).catch(() => {}))
}

buildNav()
if (getToken()) start()
else signOut()
