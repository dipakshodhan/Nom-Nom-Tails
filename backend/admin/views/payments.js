// Payment tracker: collected vs pending, by method, with one-tap reminders.
import {
  addDays, api, barChart, download, empty, esc, fmtDay, fmtTime, icon, pageHead, plural, refresh, rupees, save, stat, statusLabel, telLink, toast, todayIST, view, waLink,
} from '../lib.js'
import { openPlanInvoice, startPlan } from './invoices.js'
import { recordPayment } from './orders.js'

let range = 7
/** A meal plan booked but not paid yet: it needs its invoice sent and starting once paid. */
const newPlan = (x) => x.kind === 'subscription' && x.status === 'PENDING'
let show = 'overdue'

export async function payments() {
  const to = todayIST()
  const from = addDays(to, -(range - 1))
  const p = await api(`/admin/payments?from=${from}&to=${to}`)
  const methods = Object.fromEntries(p.collected.byMethod.map((m) => [m.method, m.amount]))
  const list = show === 'overdue' ? p.pending.filter((x) => x.overdue) : p.pending
  view().innerHTML = `${pageHead('Payments', 'Cash and UPI collected, and who still owes you.', `<button class="ghost" id="csv">${icon('download')} CSV</button>`)}
    <div class="chips">${[[7, 'Last 7 days'], [30, 'Last 30 days'], [90, 'Last 90 days']].map(([v, l]) => `<button class="chip ${v === range ? 'on' : ''}" data-range="${v}">${l}</button>`).join('')}</div>
    <div class="stats">
      ${stat('Collected', rupees(p.collected.total), `${fmtDay(p.from)} to ${fmtDay(p.to)}`, 'hot')}
      ${stat('UPI', rupees(methods.UPI || 0), methods.ONLINE ? `+ ${rupees(methods.ONLINE)} online` : '')}
      ${stat('Cash', rupees(methods.CASH || 0))}
      ${stat('Still to collect', rupees(p.pendingTotal), p.overdueTotal ? `${rupees(p.overdueTotal)} overdue` : 'nothing overdue', p.overdueTotal ? 'warn' : '')}
    </div>
    <div class="card"><h2>Collected per day</h2>
      ${barChart(p.byDay.map((d) => ({ label: new Date(d.date + 'T00:00:00').toLocaleDateString('en-IN', range > 7 ? { day: 'numeric', month: 'short' } : { weekday: 'short' }), value: d.amount })), { height: 130, highlightLast: true })}
    </div>
    <div class="section-title"><h2>To chase</h2></div>
    <div class="chips">
      <button class="chip ${show === 'overdue' ? 'on' : ''}" data-show="overdue">Overdue <b>${p.pending.filter((x) => x.overdue).length}</b></button>
      <button class="chip ${show === 'all' ? 'on' : ''}" data-show="all">All unpaid <b>${p.pending.length}</b></button>
    </div>
    <div class="list">${list.map((x) => {
      const first = x.customer.name.split(' ')[0]
      const what = x.sponsorship ? `${x.label.replace(' sponsored', '')} you sponsored` : x.kind === 'order' ? `order delivered on ${fmtDay(x.date)}` : 'meal plan'
      const msg = `Hi ${first}, a gentle reminder from Nom Nom Tails: ${rupees(x.due)} is due for the ${what}. You can pay by UPI or cash. Thank you! 🐾`
      return `<div class="item"><div class="item-top"><div><h3><a href="#/customer/${x.customer.id}">${esc(x.customer.name)}</a></h3>
        <span class="item-sub">${esc(x.sponsorship ? `${icon('heart')} ${x.label}` : x.kind === 'order' ? `Order for ${fmtDay(x.date)}` : x.label)} · ${esc(statusLabel(x.status))}</span></div>
        <div style="text-align:right"><div class="amount">${rupees(x.due)}</div>${x.overdue ? '<span class="pill warn">Overdue</span>' : '<span class="pill">Not due yet</span>'}</div></div>
        ${x.paidAmount ? `<span class="item-sub">${rupees(x.paidAmount)} of ${rupees(x.totalAmount)} paid</span>` : ''}
        <div class="item-actions">
          ${newPlan(x) ? `<button class="small primary" data-plan-invoice="${x.id}">${icon('invoice')} Send invoice</button>
          <button class="small ghost" data-plan-start="${x.id}">${icon('check')} Paid · start plan</button>` : ''}
          <button class="small ${newPlan(x) ? 'ghost' : 'primary'}" data-pay="${x.kind}:${x.id}">${icon('rupee')} Record payment</button>
          ${waLink(x.customer.phone, msg) ? `<a class="btn small ghost" href="${waLink(x.customer.phone, msg)}" target="_blank" rel="noopener">${icon('message')} WhatsApp reminder</a>` : ''}
          <button class="small ghost" data-remind="${x.kind}:${x.id}">${icon('bell')} App reminder</button>
          ${telLink(x.customer.phone) ? `<a class="btn small ghost" href="${telLink(x.customer.phone)}">${icon('phone')} Call</a>` : ''}
        </div></div>`
    }).join('') || empty(show === 'overdue' ? 'Nothing overdue' : 'Everyone has paid.', 'rupee')}</div>
    <div class="section-title"><h2>Recent payments</h2><span class="muted">${plural(p.recent.length, 'payment')}</span></div>
    ${p.recent.length ? `<div class="table-wrap stack"><table><thead><tr><th>When</th><th>Customer</th><th>For</th><th>Method</th><th class="num">Amount</th></tr></thead><tbody>
      ${p.recent.map((r) => `<tr><td data-label="When">${esc(fmtTime(r.receivedAt))}</td><td data-label="Customer">${esc(r.customer || '')}</td>
        <td data-label="For">${esc(r.for)}</td><td data-label="Method">${esc(r.method || '')}</td>
        <td data-label="Amount" class="num"><b>${r.amount < 0 ? '−' : ''}${rupees(Math.abs(r.amount))}</b>${r.amount < 0 ? ' <span class="muted">correction</span>' : ''}</td></tr>`).join('')}
      </tbody></table></div>` : empty('No payments recorded in this period.', 'invoice')}`
  view().querySelectorAll('[data-range]').forEach((b) => (b.onclick = () => { range = Number(b.dataset.range); refresh() }))
  view().querySelectorAll('[data-show]').forEach((b) => (b.onclick = () => { show = b.dataset.show; refresh() }))
  view().querySelectorAll('[data-pay]').forEach((b) => (b.onclick = () => {
    const [kind, id] = b.dataset.pay.split(':')
    const x = p.pending.find((y) => y.id === id)
    recordPayment(kind, id, x.totalAmount, x.paidAmount, null, { newPlan: newPlan(x) })
  }))
  const plan = (id) => {
    const x = p.pending.find((y) => y.id === id)
    return { id, customer: x.customer, price: x.totalAmount, status: x.status, mealPlanName: x.label, settlement: { paidAmount: x.paidAmount, method: null } }
  }
  view().querySelectorAll('[data-plan-invoice]').forEach((b) => (b.onclick = () => openPlanInvoice(plan(b.dataset.planInvoice))))
  view().querySelectorAll('[data-plan-start]').forEach((b) => (b.onclick = () => {
    const s = plan(b.dataset.planStart)
    if (!confirm(`Mark ${rupees(s.price)} received by UPI and start this plan? The customer is told it's confirmed.`)) return
    save(() => startPlan(s), 'Paid and started, customer notified')
  }))
  view().querySelectorAll('[data-remind]').forEach((b) => (b.onclick = () => {
    const [kind, id] = b.dataset.remind.split(':')
    save(() => api('/admin/payments/remind', { method: 'POST', body: { kind, id } }), 'Reminder sent to their app')
  }))
  document.getElementById('csv').onclick = () => download(`/admin/export/payments.csv?from=${from}&to=${to}`, 'payments.csv').catch((e) => toast(e.message))
}
