// Orders: filter, confirm, update status, record payments, export.
import {
  addressText, api, canOpen, contactButtons, customerName, download, esc, fmtDay, icon, isOwner, mapsLink, openForm, pageHead, refresh, rupees, save, statusLabel, statusPill, toast, toPaise, view,
} from '../lib.js'
import { confirmPaid, openInvoice } from './invoices.js'
import { bindPlanCards, planCard, waitingCard } from './subscriptions.js'

export const ORDER_STATUSES = ['PENDING', 'CONFIRMED', 'READY_FOR_DELIVERY', 'IN_DELIVERY', 'DELIVERED', 'CANCELLED']

/** Dialog to record cash/UPI received. kind: 'order' | 'subscription'. For a new plan, the full amount also starts it. */
export async function recordPayment(kind, id, total, paid, method, { newPlan = false } = {}) {
  const v = await openForm('Record payment', [
    { name: 'paid', label: `Total received so far (₹), of ${rupees(total)}`, type: 'number', step: '0.01', value: ((paid || total) / 100).toString(), required: true, inputmode: 'decimal', help: `Enter the full amount received, not just today’s part.${newPlan ? ' Once the full amount is in, the plan starts and shows in Kitchen and Deliveries.' : ''}` },
    { name: 'method', label: 'Paid by', type: 'select', options: [{ value: 'UPI', label: 'UPI' }, { value: 'CASH', label: 'Cash' }, { value: 'ONLINE', label: 'Online' }], value: method || 'UPI' },
  ])
  if (!v) return
  const path = kind === 'order' ? `/admin/orders/${id}` : `/admin/subscriptions/${id}`
  try {
    const r = await api(path, { method: 'PATCH', body: { paidAmount: toPaise(v.paid), paymentMethod: v.method } })
    toast(newPlan && r?.status === 'ACTIVE' ? 'Payment recorded and plan started, customer notified' : 'Payment recorded')
    refresh()
  } catch (err) {
    toast(err.message)
  }
}

/** A new order that isn't paid yet: send the invoice, then confirm once the money comes in. */
const awaitingPayment = (o) => o.status === 'PENDING' && o.settlement.status !== 'SETTLED'
const canInvoice = (o) => o.status !== 'CANCELLED' && canOpen('orders')
/** A new or cancelled order moves on (confirmed, packed, delivered) only once it's paid in full. */
const needsPayment = (o, next) =>
  ['PENDING', 'CANCELLED'].includes(o.status) && !['PENDING', 'CANCELLED'].includes(next) && o.settlement.status !== 'SETTLED'

/** Meals sponsored for streeties with no food: never cooked or delivered, so only awaiting payment, done or cancelled. */
const isSponsorship = (o) => o.kind === 'SPONSORSHIP'
const SPONSOR_STATUSES = [['PENDING', 'Awaiting payment'], ['DELIVERED', 'Done (paid)'], ['CANCELLED', 'Cancelled']]

export function orderCard(o, { showDate = true } = {}) {
  if (isSponsorship(o)) return sponsorshipCard(o)
  const s = o.settlement
  const due = Math.max(0, s.totalAmount - s.paidAmount)
  const phone = o.customer.phone || o.address?.phone
  return `<div class="item ${o.status === 'CANCELLED' ? 'done' : ''}">
    <div class="item-top"><div>
      <h3>${customerName(o.customer)}</h3>
      <span class="item-sub">${showDate ? `${esc(fmtDay(o.deliveryDate))} · ` : ''}#${esc(o.id.slice(-6))}</span></div>
      <div style="text-align:right"><div class="amount">${rupees(s.totalAmount)}</div>${statusPill(s.status || 'UNSETTLED')}</div></div>
    <ul class="item-lines">${o.items.map((i) => `<li><span>${i.quantity} × ${esc((i.dish || i.product).name)}</span><span class="muted">${rupees((i.dish || i.product).price * i.quantity)}</span></li>`).join('')}
      ${o.discount ? `<li><span>${icon('tag')} ${esc(o.discount.label)}${o.discount.couponCode ? ` (${esc(o.discount.couponCode)})` : ''}</span><span class="muted">−${rupees(o.discount.amount)}</span></li>` : ''}
      ${o.creditUsed ? `<li><span>${icon('gift')} Referral credit</span><span class="muted">−${rupees(o.creditUsed)}</span></li>` : ''}
      ${o.communityMeals ? `<li><span>${icon('heart')} Feed a community dog × ${o.communityMeals.count}</span><span class="muted">${rupees(o.communityMeals.amount)}</span></li>` : ''}
      ${(o.contributions || []).map((c) => `<li><span>${icon('heart')} ${esc(c.campaign)}</span><span class="muted">${rupees(c.amount)}</span></li>`).join('')}</ul>
    ${awaitingPayment(o) ? `<span class="item-sub await">⏳ Waiting for payment${o.invoice ? `: invoice ${esc(o.invoice.number)} made` : '. Send the invoice'}</span>` : o.invoice ? `<span class="item-sub">${icon('invoice')} Invoice ${esc(o.invoice.number)}</span>` : ''}
    <span class="item-sub">${icon('pin')} ${esc(addressText(o.address))}${o.adminNote ? `<br>${icon('book')} ${esc(o.adminNote)}` : ''}</span>
    ${due && s.paidAmount ? `<span class="item-sub">${rupees(s.paidAmount)} paid${s.method ? ` by ${esc(s.method)}` : ''}, ${rupees(due)} due</span>` : ''}
    <div class="item-actions">
      ${canInvoice(o) ? `<button class="small ${awaitingPayment(o) ? '' : 'ghost'}" data-invoice="${o.id}">${icon('invoice')} ${o.invoice ? 'Invoice' : 'Send invoice'}</button>` : ''}
      ${awaitingPayment(o) && canOpen('orders') ? `<button class="small ghost" data-confirm-paid="${o.id}">${icon('check')} Paid · confirm</button>` : ''}
      <select data-status="${o.id}" aria-label="Order status">${ORDER_STATUSES.map((x) => `<option value="${x}" ${x === o.status ? 'selected' : ''} ${needsPayment(o, x) ? 'disabled' : ''}>${statusLabel(x)}${needsPayment(o, x) ? ' (after payment)' : ''}</option>`).join('')}</select>
      <button class="small ghost" data-pay="${o.id}">${icon('rupee')} ${due ? 'Record payment' : 'Edit payment'}</button>
      ${contactButtons(phone, `Hi ${o.customer.name.split(' ')[0]}, this is Nom Nom Tails about your order for ${fmtDay(o.deliveryDate)}.`)}
      ${mapsLink(o.address) ? `<a class="btn small ghost" href="${mapsLink(o.address)}" target="_blank" rel="noopener">${icon('nav')} Map</a>` : ''}
      <button class="small ghost" data-note="${o.id}">${icon('book')} Note</button>
    </div></div>`
}

function sponsorshipCard(o) {
  const s = o.settlement
  const due = Math.max(0, s.totalAmount - s.paidAmount)
  const phone = o.customer.phone || o.address?.phone
  const meals = o.communityMeals?.count ?? 0
  return `<div class="item ${o.status === 'CANCELLED' ? 'done' : ''}">
    <div class="item-top"><div>
      <h3>${customerName(o.customer)}</h3>
      <span class="item-sub">${icon('heart')} Meal sponsorship · ${esc(fmtDay(String(o.createdAt).slice(0, 10)))} · #${esc(o.id.slice(-6))}</span></div>
      <div style="text-align:right"><div class="amount">${rupees(s.totalAmount)}</div>${statusPill(s.status || 'UNSETTLED')}</div></div>
    <ul class="item-lines"><li><span>${icon('heart')} ${meals} streetie meal${meals === 1 ? '' : 's'} for our feeders</span><span class="muted">${rupees(o.communityMeals?.amount ?? s.totalAmount)}</span></li></ul>
    ${awaitingPayment(o) ? `<span class="item-sub await">⏳ Waiting for payment${o.invoice ? `: invoice ${esc(o.invoice.number)} made` : '. Send the invoice'}</span>` : o.invoice ? `<span class="item-sub">${icon('invoice')} Invoice ${esc(o.invoice.number)}</span>` : ''}
    ${o.adminNote ? `<span class="item-sub">${icon('book')} ${esc(o.adminNote)}</span>` : ''}
    ${due && s.paidAmount ? `<span class="item-sub">${rupees(s.paidAmount)} paid${s.method ? ` by ${esc(s.method)}` : ''}, ${rupees(due)} due</span>` : ''}
    <div class="item-actions">
      ${canInvoice(o) ? `<button class="small ${awaitingPayment(o) ? '' : 'ghost'}" data-invoice="${o.id}">${icon('invoice')} ${o.invoice ? 'Invoice' : 'Send invoice'}</button>` : ''}
      ${awaitingPayment(o) && canOpen('orders') ? `<button class="small ghost" data-confirm-paid="${o.id}">${icon('check')} Paid · done</button>` : ''}
      <select data-status="${o.id}" aria-label="Sponsorship status">${SPONSOR_STATUSES.map(([x, l]) => `<option value="${x}" ${x === o.status ? 'selected' : ''} ${needsPayment(o, x) ? 'disabled' : ''}>${l}${needsPayment(o, x) ? ' (after payment)' : ''}</option>`).join('')}</select>
      <button class="small ghost" data-pay="${o.id}">${icon('rupee')} ${due ? 'Record payment' : 'Edit payment'}</button>
      ${contactButtons(phone, `Hi ${o.customer.name.split(' ')[0]}, this is Nom Nom Tails about your ${meals} sponsored meals for streeties.`)}
      <button class="small ghost" data-note="${o.id}">${icon('book')} Note</button>
    </div></div>`
}

/** Wires the buttons rendered by orderCard. */
export function bindOrderCards(list, root = view()) {
  root.querySelectorAll('select[data-status]').forEach((sel) =>
    sel.addEventListener('change', () => {
      if (sel.value === 'CANCELLED' && !confirm('Cancel this order? The customer is told, and any credit they used is returned.')) {
        sel.value = list.find((o) => o.id === sel.dataset.status).status
        return
      }
      save(() => api(`/admin/orders/${sel.dataset.status}`, { method: 'PATCH', body: { status: sel.value } }), `${statusLabel(sel.value)}, customer notified`)
    }),
  )
  root.querySelectorAll('[data-pay]').forEach((b) => (b.onclick = () => {
    const o = list.find((x) => x.id === b.dataset.pay)
    recordPayment('order', o.id, o.settlement.totalAmount, o.settlement.paidAmount, o.settlement.method)
  }))
  root.querySelectorAll('[data-invoice]').forEach((b) => (b.onclick = () => openInvoice(list.find((x) => x.id === b.dataset.invoice))))
  root.querySelectorAll('[data-confirm-paid]').forEach((b) => (b.onclick = () => {
    const o = list.find((x) => x.id === b.dataset.confirmPaid)
    const question = isSponsorship(o)
      ? `Mark ${rupees(o.settlement.totalAmount)} received by UPI for this meal sponsorship? The sponsor is thanked.`
      : `Mark ${rupees(o.settlement.totalAmount)} received by UPI and confirm this order? The customer is told it's confirmed.`
    if (!confirm(question)) return
    save(() => confirmPaid(o), isSponsorship(o) ? 'Paid, sponsor thanked' : 'Paid and confirmed, customer notified')
  }))
  root.querySelectorAll('[data-note]').forEach((b) => (b.onclick = async () => {
    const o = list.find((x) => x.id === b.dataset.note)
    const v = await openForm('Note for this order', [{ name: 'note', label: 'Only you see this (e.g. "leave at gate")', type: 'textarea', value: o.adminNote || '' }])
    if (v) save(() => api(`/admin/orders/${o.id}`, { method: 'PATCH', body: { adminNote: v.note || null } }), 'Note saved')
  }))
}

const filter = { status: '', kind: '', from: '', to: '', search: '' }

/** Shows just this order next time the Orders page opens (from a notification). */
export function showOrder(id) {
  Object.assign(filter, { status: '', kind: '', from: '', to: '', search: id })
}

export async function orders() {
  const qs = new URLSearchParams(Object.entries(filter).filter(([, v]) => v)).toString()
  // Meal plans live here too, in the tab that matches: new ones wait for payment, running ones count as confirmed.
  const planStatuses = { '': ['PENDING', 'ACTIVE', 'PAUSED'], PENDING: ['PENDING'], CONFIRMED: ['ACTIVE', 'PAUSED'], CANCELLED: ['CANCELLED'] }[filter.status]
  const showPlans = isOwner() && !filter.kind && !!planStatuses
  const [list, allPlans] = await Promise.all([api(`/admin/orders${qs ? '?' + qs : ''}`), showPlans ? api('/admin/subscriptions') : []])
  const q = filter.search.toLowerCase()
  const plans = allPlans
    .filter((s) => planStatuses.includes(s.status))
    .filter((s) => !q || [s.customer.name, s.customer.email, s.customer.phone, s.id].some((v) => String(v || '').toLowerCase().includes(q)))
    .sort((a, b) => Number(b.status === 'PENDING') - Number(a.status === 'PENDING') || String(a.startDate).localeCompare(String(b.startDate)))
  const chips = [['', 'All'], ...ORDER_STATUSES.map((s) => [s, s === 'PENDING' ? 'New · awaiting payment' : statusLabel(s)]), ['SPONSORSHIP', 'Sponsorships']]
  view().innerHTML = `${pageHead('Orders', `New orders, meal plans and meal sponsorships wait for payment: send the invoice on WhatsApp, then tap “Paid · confirm” (or “Paid · start plan”) when the money comes in.${isOwner() ? ' Tap a name to see the customer.' : ''}`, isOwner() ? `<button class="ghost" id="csv">${icon('download')} CSV</button>` : '')}
    <div class="chips">${chips.map(([v, l]) => `<button class="chip ${(v === 'SPONSORSHIP' ? filter.kind === v : !filter.kind && v === filter.status) ? 'on' : ''}" data-chip="${v}">${l}</button>`).join('')}</div>
    <div class="toolbar">
      <input id="f-search" aria-label="Search orders" type="search" placeholder="Search name, email, phone" value="${esc(filter.search)}">
      <label class="toolbar-date">Delivery from<input type="date" id="f-from" value="${filter.from}"></label>
      <label class="toolbar-date">to<input type="date" id="f-to" value="${filter.to}"></label>
      <button id="f-go" class="ghost">${icon('search')} Filter</button>
    </div>
    ${plans.length ? `<div class="section-title"><h2>Meal plans</h2><a href="#/subscriptions">Plan calendar</a></div>
      <div class="list" style="margin-bottom:18px">${plans.map((p) => (p.status === 'PENDING' ? waitingCard(p) : planCard(p))).join('')}</div>
      <div class="section-title"><h2>One-off orders</h2></div>` : ''}
    <div class="list">${list.map((o) => orderCard(o)).join('') || `<div class="empty"><span>${icon('heart')}</span><p>${plans.length ? 'No one-off orders match.' : 'No orders match.'}</p></div>`}</div>`
  view().querySelectorAll('[data-chip]').forEach((c) => (c.onclick = () => {
    if (c.dataset.chip === 'SPONSORSHIP') Object.assign(filter, { status: '', kind: 'SPONSORSHIP' })
    else Object.assign(filter, { status: c.dataset.chip, kind: '' })
    refresh()
  }))
  const apply = () => {
    Object.assign(filter, { search: document.getElementById('f-search').value.trim(), from: document.getElementById('f-from').value, to: document.getElementById('f-to').value })
    refresh()
  }
  document.getElementById('f-go').onclick = apply
  document.getElementById('f-search').onkeydown = (e) => e.key === 'Enter' && apply()
  if (document.getElementById('csv')) document.getElementById('csv').onclick = () => {
    const p = new URLSearchParams()
    if (filter.from) p.set('from', filter.from)
    if (filter.to) p.set('to', filter.to)
    download(`/admin/export/orders.csv?${p}`, 'orders.csv').catch((e) => toast(e.message))
  }
  bindOrderCards(list)
  bindPlanCards(plans)
}
