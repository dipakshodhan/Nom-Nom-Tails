// Delivery run: the day's stops grouped by zone, with call, map and one-tap status buttons.
import {
  addressText, api, customerName, bindDatePicker, bindSharePdf, contactButtons, datePicker, empty, esc, icon, mapsLink, mapsPlace, fmtDay, pageHead, plural, refresh, rupees, save, sharePdfButton, statusPill, todayIST, view,
} from '../lib.js'
import { recordPayment } from './orders.js'
import { bindPhotoThumbs, bindViewSwitch, deliveriesSimple, photoThumb, simpleOn, viewSwitch } from './simple.js'

let date = ''

/** Google Maps route through a zone's remaining stops (Maps allows up to 9 waypoints). */
function routeLink(stops) {
  const places = stops.map((s) => mapsPlace(s.address, s.area)).filter(Boolean).slice(0, 10)
  if (!places.length) return ''
  const destination = places.pop()
  const p = new URLSearchParams({ api: '1', destination, travelmode: 'driving' })
  if (places.length) p.set('waypoints', places.join('|'))
  return `https://www.google.com/maps/dir/?${p}`
}

function stopCard(s) {
  const done = s.status === 'DELIVERED'
  const first = s.customer.name.split(' ')[0]
  const phone = s.customer.phone || s.address?.phone
  const next =
    s.status === 'IN_DELIVERY'
      ? `<button class="small ok" data-mark="${s.kind}:${s.id}:DELIVERED">${icon('check')} Delivered</button>`
      : done
        ? `<button class="small ghost" data-mark="${s.kind}:${s.id}:UNDO">Undo</button>`
        : `<button class="small primary" data-mark="${s.kind}:${s.id}:IN_DELIVERY">${icon('truck')} On the way</button>
           <button class="small ok" data-mark="${s.kind}:${s.id}:DELIVERED">${icon('check')} Delivered</button>`
  return `<div class="item ${done ? 'done' : ''}">
    <div class="item-top"><div><h3>${customerName(s.customer)}</h3>
      <span class="item-sub">${esc(s.pincode)}${s.area ? ` · ${esc(s.area)}` : ''}${s.kind === 'subscription' ? ' · <b>Meal plan</b>' : ''}</span></div>
      <div style="text-align:right">${statusPill(s.status)}${s.amountDue ? `<div class="amount" style="margin-top:4px">${rupees(s.amountDue)}</div><span class="muted">to collect</span>` : '<div class="muted" style="margin-top:4px">Paid</div>'}</div></div>
    <ul class="item-lines">${s.items.map((i) => `<li><span>${i.quantity} × ${esc(i.name)}</span></li>`).join('')}</ul>
    <span class="item-sub">${icon('pin')} ${s.address ? esc(addressText(s.address)) : 'No saved address: call the customer'}${s.address && (s.address.lat == null || s.address.lng == null) ? '<br><span class="muted">No GPS pin: Navigate goes to the street, call if unsure</span>' : ''}${s.note ? `<br>${icon('book')} ${esc(s.note)}` : ''}</span>
    <div class="item-actions">${photoThumb(s.photo)}${next}
      ${s.amountDue ? `<button class="small ghost" data-collect="${s.kind}:${s.id}">${icon('rupee')} Collected</button>` : ''}
      ${mapsLink(s.address, s.area) ? `<a class="btn small ghost" href="${mapsLink(s.address, s.area)}" target="_blank" rel="noopener">${icon('nav')} Navigate</a>` : ''}
      ${contactButtons(phone, `Hi ${first}, your Nom Nom Tails delivery is on the way! 🐾`)}
    </div></div>`
}

export async function deliveries() {
  date ||= todayIST()
  const d = await api(`/admin/deliveries?date=${date}`)
  if (simpleOn()) return deliveriesSimple(d, (x) => { date = x; refresh() }, [`/admin/deliveries.pdf?date=${d.date}`, `delivery-run-${d.date}.pdf`, `Delivery run · ${fmtDay(d.date)}`])
  const stops = d.groups.flatMap((g) => g.stops)
  const pct = d.totals.stops ? Math.round((d.totals.delivered / d.totals.stops) * 100) : 0
  view().innerHTML = `${pageHead('Delivery run', 'Stops grouped by zone. Tap On the way and Delivered as you go: the customer gets a notification.', viewSwitch() + sharePdfButton('share-pdf'))}
    ${datePicker('ddate', d.date)}
    <div class="stats">
      <div class="stat hot"><span class="stat-label">Delivered</span><b>${d.totals.delivered}/${d.totals.stops}</b>
        <div class="rank-track" style="background:rgba(255,255,255,.2)"><div class="rank-fill" style="width:${pct}%"></div></div></div>
      <div class="stat"><span class="stat-label">To collect</span><b>${rupees(d.totals.toCollect)}</b><span class="stat-note">cash or UPI</span></div>
    </div>
    ${d.groups.length ? d.groups.map((g) => {
      const left = g.stops.filter((s) => s.status !== 'DELIVERED')
      const route = routeLink(left)
      return `<div class="zone-head"><h2>${esc(g.zone)}</h2><span class="pill">${plural(g.stops.length, 'stop')}</span>
        ${route ? `<a class="btn small ghost no-print" style="margin-left:auto" href="${route}" target="_blank" rel="noopener">${icon('nav')} Route</a>` : ''}</div>
        <div class="list">${[...left, ...g.stops.filter((s) => s.status === 'DELIVERED')].map(stopCard).join('')}</div>`
    }).join('') : empty('No deliveries on this day.', 'truck')}`
  bindDatePicker('ddate', d.date, (x) => { date = x; refresh() })
  bindViewSwitch()
  bindPhotoThumbs()
  bindSharePdf('share-pdf', `/admin/deliveries.pdf?date=${d.date}`, `delivery-run-${d.date}.pdf`, `Delivery run · ${fmtDay(d.date)}`)
  view().querySelectorAll('[data-mark]').forEach((b) => (b.onclick = () => {
    const [kind, id, status] = b.dataset.mark.split(':')
    // Undo puts an order back to "on the way" and clears a meal plan delivery's mark.
    const target = status === 'UNDO' ? (kind === 'order' ? 'IN_DELIVERY' : null) : status
    const call = kind === 'order'
      ? api(`/admin/orders/${id}`, { method: 'PATCH', body: { status: target } })
      : api(`/admin/subscription-deliveries/${id}/${d.date}`, { method: 'PUT', body: { status: target } })
    save(() => call, status === 'DELIVERED' ? 'Marked delivered' : status === 'UNDO' ? 'Undone' : 'On the way, customer notified')
  }))
  view().querySelectorAll('[data-collect]').forEach((b) => (b.onclick = () => {
    const [kind, id] = b.dataset.collect.split(':')
    const s = stops.find((x) => x.id === id)
    recordPayment(kind, id, s.totalAmount, s.paidAmount, s.paymentMethod)
  }))
}
