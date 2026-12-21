// The notification bell: every order and subscription update (new order, payment, status change,
// invoice sent, customer pause/skip...). Checks every 20 seconds while the app is open, pops up new
// updates in the corner, and shows a phone notification when the app is in the background and
// alerts are switched on.
import { $, api, esc, fmtTime, getToken, icon, isOwner } from '../lib.js'

const POLL_MS = 20000
let items = []
let unread = 0
let latest = ''
let timer = 0
let started = false
let onOpenOrder = () => {}

/** Where tapping an order notification goes (set by admin.js, so it can open the Orders page on that order). */
export const whenOrderOpened = (fn) => { onOpenOrder = fn }

const TYPE_ICON = {
  ORDER_PLACED: ['orders', 'new'],
  ORDER_CONFIRMED: ['check', 'ok'],
  ORDER_PAYMENT: ['rupee', 'ok'],
  ORDER_READY_FOR_DELIVERY: ['box', ''],
  ORDER_IN_DELIVERY: ['truck', ''],
  ORDER_DELIVERED: ['check', 'ok'],
  ORDER_CANCELLED: ['x', 'bad'],
  ORDER_UPDATED: ['heart', ''],
  SPONSORSHIP_PLACED: ['heart', 'new'],
  INVOICE_SENT: ['invoice', ''],
  SUBSCRIPTION_CREATED: ['calendar', 'new'],
  SUBSCRIPTION_ACTIVE: ['check', 'ok'],
  SUBSCRIPTION_PAYMENT: ['rupee', 'ok'],
  SUBSCRIPTION_UPDATED: ['calendar', ''],
  SUBSCRIPTION_CANCELLED: ['x', 'bad'],
}
const typeIcon = (t) => TYPE_ICON[t] || (t.includes('PAID') ? ['rupee', 'ok'] : ['bell', ''])

function ago(iso) {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const h = Math.floor(mins / 60)
  return h < 24 ? `${h} h ago` : fmtTime(iso)
}

function row(n) {
  const [ic, tone] = typeIcon(n.type)
  return `<button type="button" class="notif ${n.isRead ? '' : 'unread'}" data-notif="${esc(n.id)}">
    <span class="notif-ic ${tone}">${icon(ic)}</span>
    <span class="notif-text"><b>${esc(n.title)}</b><span>${esc(n.body)}</span>
      <small>${esc(ago(n.createdAt))}${n.by ? ` · by ${esc(n.by)}` : ''}</small></span>
  </button>`
}

function paintBadge() {
  document.querySelectorAll('[data-bell]').forEach((b) => {
    const badge = b.querySelector('.bell-badge')
    badge.textContent = unread > 99 ? '99+' : String(unread)
    badge.hidden = unread === 0
    b.setAttribute('aria-label', unread ? `Notifications, ${unread} new` : 'Notifications')
  })
  const base = 'Nom Nom Tails Admin'
  document.title = unread ? `(${unread}) ${base}` : base
  if ('setAppBadge' in navigator) (unread ? navigator.setAppBadge(unread) : navigator.clearAppBadge()).catch?.(() => {})
}

function alertsButton() {
  if (!('Notification' in window)) return ''
  if (Notification.permission === 'default') return `<button type="button" class="small ghost" id="notif-allow">${icon('bell')} Phone alerts</button>`
  if (Notification.permission === 'denied') return '<span class="muted small-note">Phone alerts are blocked in your browser settings.</span>'
  return '<span class="pill on">Alerts on</span>'
}

function paintPanel() {
  const panel = $('#notif-panel')
  if (!panel?.open) return
  const today = new Date().toDateString()
  const fresh = items.filter((n) => new Date(n.createdAt).toDateString() === today)
  const older = items.filter((n) => new Date(n.createdAt).toDateString() !== today)
  panel.querySelector('.notif-list').innerHTML = items.length
    ? `${fresh.length ? `<p class="nav-group">Today</p>${fresh.map(row).join('')}` : ''}${older.length ? `<p class="nav-group">Earlier</p>${older.map(row).join('')}` : ''}`
    : `<div class="empty"><span>${icon('bell')}</span><p>No updates yet. New orders, payments and changes show up here.</p></div>`
  panel.querySelector('.notif-tools').innerHTML = alertsButton()
  $('#notif-allow')?.addEventListener('click', askPermission)
}

function open(n) {
  $('#notif-panel').close()
  if (n.orderId) return onOpenOrder(n.orderId)
  if (n.subscriptionId && isOwner()) return (location.hash = '#/subscriptions')
  if (n.customer && isOwner()) location.hash = `#/customer/${n.customer.id}`
}

async function openPanel() {
  const panel = $('#notif-panel')
  panel.showModal()
  paintPanel()
  await check()
  // Opening the bell counts as reading everything in it.
  if (unread) {
    api('/admin/notifications/read', { method: 'POST' }).catch(() => {})
    unread = 0
    paintBadge()
  }
}

async function askPermission() {
  try {
    await Notification.requestPermission()
  } catch {}
  paintPanel()
}

// ---- Pop-ups ----

function popUp(n) {
  const stack = $('#popups')
  const [ic, tone] = typeIcon(n.type)
  const el = document.createElement('button')
  el.type = 'button'
  el.className = 'popup'
  el.innerHTML = `<span class="notif-ic ${tone}">${icon(ic)}</span><span class="notif-text"><b>${esc(n.title)}</b><span>${esc(n.body)}</span></span>`
  el.onclick = () => {
    dismiss()
    open(n)
  }
  const dismiss = () => {
    el.classList.add('out')
    setTimeout(() => el.remove(), 260)
  }
  stack.prepend(el)
  while (stack.children.length > 3) stack.lastElementChild.remove()
  setTimeout(dismiss, 7000)
}

let audio = null
function chime() {
  try {
    audio ??= new AudioContext()
    if (audio.state === 'suspended') return
    const t = audio.currentTime
    for (const [freq, at] of [[880, 0], [1318.5, 0.12]]) {
      const o = audio.createOscillator()
      const g = audio.createGain()
      o.frequency.value = freq
      g.gain.setValueAtTime(0.0001, t + at)
      g.gain.exponentialRampToValueAtTime(0.12, t + at + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.35)
      o.connect(g).connect(audio.destination)
      o.start(t + at)
      o.stop(t + at + 0.4)
    }
  } catch {}
}
// Browsers allow sound only after a tap, so get the audio ready on the first one.
window.addEventListener('pointerdown', () => { try { audio ??= new AudioContext(); audio.resume() } catch {} }, { once: true })

async function systemNotify(n) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return
  try {
    const reg = await navigator.serviceWorker?.getRegistration()
    const opts = { body: n.body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: n.id, data: { hash: n.orderId ? '#/orders' : '#/today' } }
    if (reg) await reg.showNotification(n.title, opts)
    else new Notification(n.title, opts)
  } catch {}
}

// ---- Checking for updates ----

async function check() {
  if (!getToken()) return
  try {
    const qs = latest ? `?since=${encodeURIComponent(latest)}` : ''
    const res = await api(`/admin/notifications${qs}`)
    const fresh = latest ? res.items.filter((n) => !items.some((x) => x.id === n.id)) : []
    items = latest ? [...fresh, ...items].slice(0, 100) : res.items
    if (items[0]) latest = items[0].createdAt
    unread = res.unread
    paintBadge()
    paintPanel()
    const forMe = fresh.filter((n) => !n.isRead).reverse()
    if (forMe.length) {
      if (document.hidden) forMe.slice(-3).forEach(systemNotify)
      else {
        forMe.slice(-3).forEach(popUp)
        chime()
      }
    }
  } catch {
    /* offline or signed out: try again next time */
  }
}

function schedule() {
  clearTimeout(timer)
  timer = setTimeout(async () => {
    await check()
    schedule()
  }, document.hidden ? POLL_MS * 3 : POLL_MS)
}

/** Starts the bell after sign in. */
export function startBell() {
  items = []
  latest = ''
  unread = 0
  document.querySelectorAll('[data-bell]').forEach((b) => (b.onclick = openPanel))
  if (!started) {
    started = true
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && getToken()) check()
      schedule()
    })
    $('#notif-panel').addEventListener('click', (e) => {
      if (e.target.id === 'notif-panel' || e.target.closest('#notif-close')) return $('#notif-panel').close()
      const b = e.target.closest('[data-notif]')
      if (b) open(items.find((n) => n.id === b.dataset.notif))
    })
  }
  check()
  schedule()
}

export function stopBell() {
  clearTimeout(timer)
  items = []
  latest = ''
  unread = 0
  paintBadge()
}
