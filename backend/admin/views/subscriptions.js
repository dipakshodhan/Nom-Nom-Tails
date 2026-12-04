// Subscriptions: a calendar of upcoming deliveries, pauses and skips, plus plans to follow up on.
import {
  api, contactButtons, dayName, empty, esc, fmtDate, fmtDay, icon, pageHead, plural, refresh, rupees, save, statusLabel, statusPill, todayIST, view,
} from '../lib.js'
import { recordPayment } from './orders.js'

let tab = 'calendar'
const STATUSES = ['PENDING', 'ACTIVE', 'PAUSED', 'CANCELLED', 'EXPIRED']

const names = (list) => list.map((x) => `<span>${esc(x.customer)}${x.plan ? ` <span class="muted">(${esc(x.plan)})</span>` : ''}</span>`).join('')

function followCard(s, note) {
  const c = s.customer
  const first = c.name.split(' ')[0]
  const msg = s.daysAgo != null
    ? `Hi ${first}, we miss feeding your pup! Would you like to restart your ${s.mealPlanName} with Nom Nom Tails? 🐾`
    : `Hi ${first}, your ${s.mealPlanName} with Nom Nom Tails ends on ${fmtDay(s.endDate)}. Shall we renew it so the meals keep coming? 🐾`
  return `<div class="item"><div class="item-top"><div><h3><a href="#/customer/${c.id}">${esc(c.name)}</a></h3>
    <span class="item-sub">${esc(s.mealPlanName)} · ${esc(dayName(s.deliveryDay))}</span></div>${note}</div>
    <div class="item-actions">${contactButtons(c.phone, msg)}</div></div>`
}

/** A booked plan that isn't paid yet: collect the money, then start it. */
function waitingCard(s) {
  const c = s.customer
  const due = Math.max(0, s.price - s.settlement.paidAmount)
  const msg = `Hi ${c.name.split(' ')[0]}, thank you for booking ${s.mealPlanName} with Nom Nom Tails! 🐾 Please pay ${rupees(due)} by UPI and we'll confirm your plan straight away.`
  return `<div class="item"><div class="item-top"><div><h3><a href="#/customer/${c.id}">${esc(c.name)}</a></h3>
    <span class="item-sub">${esc(s.mealPlanName)} · ${esc(dayName(s.deliveryDay))} · from ${fmtDay(s.startDate)}</span></div>
    <div style="text-align:right"><div class="amount">${rupees(s.price)}</div>${statusPill(s.settlement.status)}</div></div>
    <span class="item-sub await">⏳ Waiting for payment${s.settlement.paidAmount ? `: ${rupees(s.settlement.paidAmount)} paid, ${rupees(due)} due` : ''}. If it's paid after the start day, the plan moves so no days are lost.</span>
    <div class="item-actions"><button class="small" data-start="${s.id}">${icon('check')} Paid · start plan</button>
      <button class="small ghost" data-pay="${s.id}">${icon('rupee')} Record part payment</button>
      ${contactButtons(c.phone, msg)}</div></div>`
}

export async function subscriptions() {
  const [cal, all, waiting] = await Promise.all([
    api('/admin/subscription-calendar?days=14'),
    tab === 'all' ? api('/admin/subscriptions') : null,
    api('/admin/subscriptions?status=PENDING'),
  ])
  const t = todayIST()
  const follow = cal.ending.filter((s) => !s.isAutoRenew).length + cal.lapsed.length
  let body = ''
  if (tab === 'calendar') {
    body = `<div class="cal">${cal.calendar.map((d) => {
      const tags = [
        d.skipped.length && `<span class="pill s-paused">${icon('skip')} ${d.skipped.length} skipped</span>`,
        d.paused.length && `<span class="pill s-paused">${d.paused.length} paused</span>`,
        d.starting.length && `<span class="pill on">${d.starting.length} starting</span>`,
        d.ending.length && `<span class="pill warn">${d.ending.length} ending</span>`,
      ].filter(Boolean).join('')
      return `<div class="cal-day ${d.date === t ? 'today' : ''}"><div class="cal-head"><h3>${esc(fmtDay(d.date))}${d.date === t ? ' · Today' : ''}</h3>
        <span class="pill ${d.deliveries.length ? 'orange' : ''}">${plural(d.deliveries.length, 'delivery', 'deliveries')}</span></div>
        ${tags ? `<div class="cal-tags" style="margin-top:6px">${tags}</div>` : ''}
        ${d.deliveries.length ? `<p class="cal-names">${names(d.deliveries)}</p>` : ''}
        ${d.skipped.length ? `<p class="cal-names muted">Skipped: ${names(d.skipped)}</p>` : ''}
        ${d.paused.length ? `<p class="cal-names muted">Paused: ${names(d.paused)}</p>` : ''}
        ${d.ending.length ? `<p class="cal-names muted">Last delivery window ends: ${names(d.ending)}</p>` : ''}</div>`
    }).join('')}</div>`
  } else if (tab === 'follow') {
    body = `<div class="section-title"><h2>Ending in the next 3 weeks</h2></div>
      <div class="list">${cal.ending.map((s) => followCard(s, `<div style="text-align:right"><b>${s.daysLeft === 0 ? 'Ends today' : `${s.daysLeft} days left`}</b><br>${s.isAutoRenew ? '<span class="pill on">Auto-renews</span>' : '<span class="pill warn">Ask to renew</span>'}</div>`)).join('') || empty('No plans ending soon.', '📅')}</div>
      <div class="section-title"><h2>Ended lately, not renewed</h2></div>
      <div class="list">${cal.lapsed.map((s) => followCard(s, `<div style="text-align:right"><b>Ended ${s.daysAgo} days ago</b><br><span class="pill">Win back</span></div>`)).join('') || empty('Nobody has lapsed in the last 30 days.', '💛')}</div>`
  } else {
    body = `<div class="list">${all.map((s) => `<div class="item"><div class="item-top"><div>
        <h3><a href="#/customer/${s.customer.id}">${esc(s.customer.name)}</a></h3>
        <span class="item-sub">${esc(s.mealPlanName)} · ${esc(dayName(s.deliveryDay) || s.slot || '')} · ${fmtDate(s.startDate)} – ${fmtDate(s.endDate)}${s.isAutoRenew ? ' · auto-renew' : ''}</span></div>
        <div style="text-align:right"><div class="amount">${rupees(s.price)}</div>${statusPill(s.settlement.status)}</div></div>
        ${s.status === 'PAUSED' && s.pausedFrom ? `<span class="item-sub">Paused from ${fmtDate(s.pausedFrom)}${s.pausedUntil ? ` until ${fmtDate(s.pausedUntil)}` : ''}</span>` : ''}
        ${(s.skippedDates || []).length ? `<span class="item-sub">Skipped: ${s.skippedDates.map(fmtDay).join(', ')}</span>` : ''}
        <div class="item-actions"><select data-sub="${s.id}" aria-label="Status">${STATUSES.map((x) => `<option value="${x}" ${x === s.status ? 'selected' : ''}>${statusLabel(x)}</option>`).join('')}</select>
          <button class="small ghost" data-pay="${s.id}">${icon('rupee')} Payment</button></div></div>`).join('') || empty('No subscriptions yet.', '📅')}</div>`
  }
  view().innerHTML = `${pageHead('Subscriptions', `${cal.counts.active} active · ${cal.counts.paused} paused · ${cal.counts.deliveriesInRange} deliveries in the next 2 weeks`)}
    ${waiting.length ? `<div class="section-title"><h2>New plans waiting for payment</h2></div><div class="list" style="margin-bottom:18px">${waiting.map(waitingCard).join('')}</div>` : ''}
    <div class="chips">
      <button class="chip ${tab === 'calendar' ? 'on' : ''}" data-tab="calendar">Next 2 weeks</button>
      <button class="chip ${tab === 'follow' ? 'on' : ''}" data-tab="follow">Follow up <b>${follow}</b></button>
      <button class="chip ${tab === 'all' ? 'on' : ''}" data-tab="all">All plans</button>
    </div>${body}`
  view().querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => { tab = b.dataset.tab; refresh() }))
  view().querySelectorAll('select[data-sub]').forEach((sel) =>
    sel.addEventListener('change', () => save(() => api(`/admin/subscriptions/${sel.dataset.sub}`, { method: 'PATCH', body: { status: sel.value } }), 'Subscription updated')),
  )
  view().querySelectorAll('[data-pay]').forEach((b) => (b.onclick = () => {
    const s = [...(all || []), ...waiting].find((x) => x.id === b.dataset.pay)
    recordPayment('subscription', s.id, s.price, s.settlement.paidAmount, s.settlement.method)
  }))
  view().querySelectorAll('[data-start]').forEach((b) => (b.onclick = () => {
    const s = waiting.find((x) => x.id === b.dataset.start)
    if (!confirm(`Mark ${rupees(s.price)} received by UPI and start this plan? The customer is told it's confirmed.`)) return
    save(
      () => api(`/admin/subscriptions/${s.id}`, { method: 'PATCH', body: { status: 'ACTIVE', paidAmount: s.price, paymentMethod: s.settlement.method || 'UPI' } }),
      'Paid and started, customer notified',
    )
  }))
}
