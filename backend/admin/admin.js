// Nom Nom Tails admin app. Plain JavaScript modules talking to this same API under /api/admin.
// Pages live in views/*.js; lib.js has the shared helpers.
import { $, $$, api, canOpen, esc, getToken, icon, isManager, isOwner, setMe, setRerender, setToken, toast, whenSignedOut } from './lib.js'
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
import { staff } from './views/staff.js'
import { stock } from './views/stock.js'
import { purchases } from './views/purchases.js'
import { accounts } from './views/accounts.js'
import { invoiceSettings } from './views/invoices.js'
import { gateway } from './views/gateway.js'
import { seo } from './views/seo.js'
import { cfPacking, cfProduction } from './views/cf-ops.js'
import { cfCalendar } from './views/cf-calendar.js'
import { cfNewMonth } from './views/cf-new-month.js'
import { cfFeeders, cfRoutes } from './views/cf-feeders.js'
import { cfBills, cfPayroll, cfPurchasing } from './views/cf-money.js'
import { cfDashboard, cfRecipes } from './views/cf-setup.js'
import { navLabel, t as staffWord } from './views/staff-lang.js'
import { puppy } from './fx.js'
import { resumeSharing, runnersPage, stopSharing } from './views/runners.js'

// Preview photos that fail to load are hidden. Done here because the page's security rules block inline onerror handlers.
document.addEventListener('error', (e) => { if (e.target instanceof HTMLImageElement && e.target.hasAttribute('data-hide-broken')) e.target.style.visibility = 'hidden' }, true)
import { startBell, stopBell, whenOrderOpened } from './views/notifications.js'
import { showOrder } from './views/orders.js'

/** Every page. tab: shown in the phone's bottom bar. area: the staff section that opens it (none = owner only, 'super' = super admin only). */
const PAGES = [
  { id: 'today', label: 'Today', icon: 'home', group: 'Daily', tab: true, render: today },
  { id: 'orders', label: 'Orders', icon: 'orders', group: 'Daily', tab: true, area: 'orders', render: orders },
  { id: 'kitchen', label: 'Kitchen', icon: 'bowl', group: 'Daily', tab: true, area: ['kitchen', 'manager'], render: kitchen },
  { id: 'deliveries', label: 'Deliveries', icon: 'truck', group: 'Daily', tab: true, area: ['delivery', 'manager'], render: deliveries },
  { id: 'runners', label: 'Where are my runners', short: 'Runners', icon: 'pin', group: 'Daily', area: 'manager', render: runnersPage },
  { id: 'payments', label: 'Payments', icon: 'card', group: 'Daily', render: payments },
  { id: 'subscriptions', label: 'Subscriptions', icon: 'calendar', group: 'Customers', render: subscriptions },
  { id: 'customers', label: 'Customers', icon: 'users', group: 'Customers', render: customers },
  { id: 'sales', label: 'Sales', icon: 'chart', group: 'Grow', render: sales },
  { id: 'coupons', label: 'Coupons & referrals', short: 'Coupons', icon: 'tag', group: 'Grow', render: coupons },
  { id: 'campaigns', label: 'Kindness', icon: 'heart', group: 'Grow', render: campaigns },
  { id: 'announce', label: 'Announce', icon: 'bell', group: 'Grow', render: announce },
  { id: 'seo', label: 'SEO & sharing', short: 'SEO', icon: 'globe', group: 'Grow', render: seo },
  // Community dog food: its own section, separate from website orders. Staff get production / packing / their own deliveries.
  { id: 'cf-production', label: 'Production', icon: 'bowl', group: 'Community food', tab: 'staff', cfTab: true, area: ['cf_production', 'manager'], render: cfProduction },
  { id: 'cf-packing', label: 'Packing & delivery', short: 'Packing', icon: 'truck', group: 'Community food', tab: 'staff', cfTab: true, area: ['cf_packing', 'cf_delivery', 'manager'], render: cfPacking },
  { id: 'cf-calendar', label: 'Calendar', icon: 'calendar', group: 'Community food', cfTab: true, area: 'manager', render: cfCalendar },
  { id: 'cf-new-month', label: 'New month', icon: 'check', group: 'Community food', area: 'manager', render: cfNewMonth },
  { id: 'cf-customers', label: 'Customers', icon: 'users', group: 'Community food', cfTab: true, area: 'manager', render: cfFeeders },
  { id: 'cf-routes', label: 'Delivery routes', short: 'Routes', icon: 'pin', group: 'Community food', area: 'manager', render: cfRoutes },
  { id: 'cf-bills', label: 'Bills & payments', short: 'Bills', icon: 'rupee', group: 'Community food', render: cfBills },
  { id: 'cf-purchasing', label: 'Purchasing & stock', short: 'Buying', icon: 'cart', group: 'Community food', area: 'manager', render: cfPurchasing },
  { id: 'cf-recipes', label: 'Recipes & costs', short: 'Recipes', icon: 'layers', group: 'Community food', area: 'manager', render: cfRecipes },
  { id: 'cf-staff', label: 'Staff & payroll', short: 'Payroll', icon: 'staff', group: 'Community food', render: cfPayroll },
  { id: 'cf-dashboard', label: 'Dashboard', icon: 'chart', group: 'Community food', render: cfDashboard },
  { id: 'accounts', label: 'Accounts', icon: 'book', group: 'Money & stock', render: accounts },
  { id: 'purchases', label: 'Purchasing', icon: 'cart', group: 'Money & stock', area: 'manager', render: purchases },
  { id: 'stock', label: 'Stock', icon: 'archive', group: 'Money & stock', area: 'manager', render: stock },
  { id: 'products', label: 'Dishes', icon: 'box', group: 'Menu & setup', render: products },
  { id: 'plans', label: 'Meal plans', icon: 'layers', group: 'Menu & setup', render: plans },
  { id: 'areas', label: 'Delivery areas', short: 'Areas', icon: 'pin', group: 'Menu & setup', render: pincodes },
  { id: 'export', label: 'Export CSV', short: 'Export', icon: 'download', group: 'Menu & setup', render: exportCsv },
  { id: 'invoice-settings', label: 'Invoice settings', short: 'Invoices', icon: 'invoice', group: 'Menu & setup', render: invoiceSettings },
  { id: 'online-payments', label: 'Online payments', short: 'Online pay', icon: 'card', group: 'Menu & setup', area: 'super', render: gateway },
  { id: 'staff', label: 'Staff logins', short: 'Staff', icon: 'staff', group: 'Menu & setup', area: 'super', render: staff },
]
/** Short name in menus; staff see their pages in their chosen language. */
const navName = (p) => (isOwner() ? '' : p.id === 'cf-packing' && !canOpen('cf_packing') ? staffWord('myDeliveries') : navLabel(p.id)) || p.short || p.label
/** The pages this login can open: everything for the owner, only their sections for staff. */
const visible = () => PAGES.filter((p) => [].concat(p.area || 'owner').some(canOpen))
/** In the phone's bottom bar: tab true for everyone, 'staff' only for staff logins (the owner's bar is already full). */
const CF = 'Community food'
/** Which half of the admin the owner is in: the website shop, or community food. The phone's bottom bar follows it. */
let mode = 'shop'
const isTab = (p) => (mode === 'cf' && isOwner() ? !!p.cfTab : p.tab === true || (p.tab === 'staff' && !isOwner()))
const hasBoth = () => { const g = new Set(visible().map((p) => p.group)); return g.has(CF) && [...g].some((x) => x !== CF) }
// Hidden routes reached from other pages.
const HIDDEN = { customer: { parent: 'customers', render: customer, ownerOnly: true } }
// Names used by the old admin page, so a saved tab still opens the right place.
const OLD = { 'cf-feeders': 'cf-customers', dashboard: 'today', users: 'customers', subs: 'subscriptions', pincodes: 'areas', notify: 'announce' }

// ---- Navigation ----

let moreBound = false
function buildNav() {
  // When a login can open both halves, the side menu and the More sheet show only the half you are in.
  const pages = hasBoth() ? visible().filter((p) => (p.group === CF) === (mode === 'cf')) : visible()
  const groups = [...new Set(pages.map((p) => p.group))]
  $('#side-nav').innerHTML = groups
    .map((g) => `<p class="nav-group">${esc(g)}</p>` + pages.filter((p) => p.group === g).map((p) => `<a href="#/${p.id}" data-page="${p.id}">${icon(p.icon)}<span>${esc(isOwner() ? p.label : navName(p))}</span></a>`).join(''))
    .join('')
  $('#tabbar').innerHTML =
    pages.filter(isTab).map((p) => `<a href="#/${p.id}" data-page="${p.id}">${icon(p.icon)}<span>${esc(navName(p))}</span></a>`).join('') +
    `<button id="more-btn" type="button" aria-haspopup="dialog">${icon('more')}<span>More</span></button>`
  $('#more-grid').innerHTML =
    groups
      .map((g) => {
        const items = pages.filter((p) => p.group === g && !isTab(p))
        return items.length
          ? `<p class="nav-group">${esc(g)}</p><div class="more-items">${items.map((p) => `<a href="#/${p.id}" data-page="${p.id}">${icon(p.icon)}<span>${esc(navName(p))}</span></a>`).join('')}</div>`
          : ''
      })
      .join('') +
    `<div class="more-foot"><p class="who" id="who-more"></p><button id="install-more" class="install-btn" hidden>${icon('install')} Install app</button>
      <button id="logout-more" class="ghost">${icon('logout')} Sign out</button></div>`
  // One tap between the shop and community food (owner, or anyone who can open both halves).
  const sw = $('#section-switch')
  sw.hidden = !hasBoth()
  if (!sw.hidden) {
    const cfHome = (() => { try { return localStorage.getItem('nnt_cf_page') } catch { return null } })()
    const all = visible()
    const firstCf = all.find((p) => p.id === cfHome && p.group === CF) ?? all.find((p) => p.group === CF)
    const firstShop = all.find((p) => p.group !== CF)
    sw.innerHTML = `<a href="#/${firstShop.id}" class="${mode === 'shop' ? 'on' : ''}">${icon('home')}<span>Shop</span></a>
      <a href="#/${firstCf.id}" class="${mode === 'cf' ? 'on' : ''}">${icon('heart')}<span>Community food</span></a>`
  }
  $('#more-btn').onclick = () => $('#more').showModal()
  if (!moreBound) {
    moreBound = true
    $('#more').addEventListener('click', (e) => {
      if (e.target.id === 'more' || e.target.closest('a')) $('#more').close()
    })
  }
  $('#logout-more').onclick = signOut
  $$('.install-btn').forEach((b) => (b.onclick = install))
}

function route() {
  const [name = 'today', ...rest] = location.hash.replace(/^#\/?/, '').split('/')
  const id = OLD[name] || name
  if (HIDDEN[id] && (!HIDDEN[id].ownerOnly || isOwner())) return { id: HIDDEN[id].parent, render: HIDDEN[id].render, args: rest.map(decodeURIComponent) }
  const pages = visible()
  const page = pages.find((p) => p.id === id) || pages[0]
  return { id: page.id, render: page.render, args: rest.map(decodeURIComponent) }
}

let renderId = 0
async function render() {
  const { id, render: fn, args } = route()
  const page = visible().find((p) => p.id === id)
  const nextMode = page?.group === CF ? 'cf' : 'shop'
  if (nextMode !== mode) { mode = nextMode; buildNav() }
  if (mode === 'cf') { try { localStorage.setItem('nnt_cf_page', id) } catch {} }
  // Community pages get a strip of all community pages, so switching is one tap on phone and PC.
  const cfPages = visible().filter((p) => p.group === CF)
  const strip = $('#cf-strip')
  strip.hidden = mode !== 'cf' || cfPages.length < 2
  if (!strip.hidden) {
    strip.innerHTML = cfPages.map((p) => `<a href="#/${p.id}" class="${p.id === id ? 'on' : ''}">${icon(p.icon)}<span>${esc(navName(p))}</span></a>`).join('')
    strip.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'center' })
  }
  $$('[data-page]').forEach((a) => a.classList.toggle('active', a.dataset.page === id))
  $('#more-btn')?.classList.toggle('active', !isTab(visible().find((p) => p.id === id) ?? {}))
  const mine = ++renderId
  const view = $('#view')
  if (!view.dataset.page || view.dataset.page !== location.hash) view.innerHTML = `<div class="loading pup-loader" aria-label="Loading"><div class="pup-bounce">${puppy({ size: 76 })}</div><i class="pup-shadow"></i></div>`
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

// The same puppy as the website greets everyone at sign in.
$('.login-card h1')?.insertAdjacentHTML('beforebegin', `<div class="login-pup">${puppy({ size: 96, cls: 'pup-peek-in' })}</div>`)

function signOut() {
  stopBell()
  stopSharing()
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
    if (!['ADMIN', 'STAFF'].includes(json.data.user.role)) throw new Error('This account is not an admin or staff login.')
    setToken(json.data.token)
    await start()
  } catch (err) {
    $('#login-error').textContent = err.message
  }
})
$('#logout').addEventListener('click', signOut)

async function start() {
  // Which sections to show. A customer token, or a login switched off, lands back on sign in.
  let me
  try {
    me = await api('/admin/me')
  } catch (err) {
    signOut()
    $('#login-error').textContent = err.message
    return
  }
  setMe(me)
  // Staff get bigger text and tabs everywhere (simple staff screens).
  document.body.classList.toggle('staff', !isOwner() && !isManager())
  buildNav()
  const who = `${esc(me.name)}<small>${me.role === 'ADMIN' ? (me.isSuperAdmin ? 'Super admin' : 'Owner') : 'Staff'}</small>`
  $('#who').innerHTML = who
  $('#who-more').innerHTML = who
  $('#login').hidden = true
  $('#app').hidden = false
  if (!location.hash) {
    let saved = ''
    try { saved = localStorage.getItem('nnt_admin_tab') || '' } catch {}
    history.replaceState(null, '', `#/${OLD[saved] || saved || visible()[0].id}`)
  }
  render()
  startBell()
  resumeSharing()
}

// Tapping an order update opens the Orders page on that order (or Today for logins without Orders).
whenOrderOpened((id) => {
  if (!canOpen('orders')) return (location.hash = '#/deliveries')
  showOrder(id)
  if (location.hash === '#/orders') render()
  else location.hash = '#/orders'
})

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

if (getToken()) start()
else signOut()
