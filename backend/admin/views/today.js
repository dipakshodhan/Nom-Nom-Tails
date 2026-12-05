// Today: what needs doing now, at a glance.
import { confirmPaid, openInvoice } from './invoices.js'
import { bindPlanCards, waitingCard } from './subscriptions.js'
import { addDays, api, barChart, esc, fmtDay, icon, isOwner, plural, rupees, save, stat, todayIST, view } from '../lib.js'

export async function today() {
  const t = todayIST()
  const [stats, run, kitchen, pay, cal, pending, sales, stockAlerts, plans] = await Promise.all([
    api('/admin/stats'),
    api(`/admin/deliveries?date=${t}`),
    api(`/admin/kitchen?date=${addDays(t, 1)}`),
    api('/admin/payments'),
    api('/admin/subscription-calendar?days=7'),
    api('/admin/orders?status=PENDING&limit=6'),
    api('/admin/sales?days=7'),
    // Low stock (owner only; a failure here shouldn't stop the page).
    api('/admin/stock/alerts').catch(() => null),
    // New meal plans waiting for payment (owner only).
    isOwner() ? api('/admin/subscriptions?status=PENDING').catch(() => []) : [],
  ])
  const hour = Number(new Date(Date.now() + 330 * 60000).toISOString().slice(11, 13))
  const hello = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  const endingSoon = cal.ending.filter((s) => s.daysLeft <= 7)
  const overdue = pay.pending.filter((p) => p.overdue)
  view().innerHTML = `
    <div class="page-head"><div><p class="muted">${esc(fmtDay(t))}</p><h1>${hello} 🐾</h1></div></div>
    <div class="stats">
      ${stat('Deliveries today', `${run.totals.delivered}/${run.totals.stops}`, run.totals.stops ? 'delivered' : 'nothing to deliver', 'hot')}
      ${stat('To collect today', rupees(run.totals.toCollect), 'cash or UPI on delivery')}
      ${stat("Tomorrow's portions", kitchen.totals.portions, `${plural(kitchen.totals.orders, 'order')} + ${plural(kitchen.totals.subscriptionDeliveries, 'plan delivery', 'plan deliveries')}`)}
      ${stat('Unpaid', rupees(pay.pendingTotal), overdue.length ? `${rupees(pay.overdueTotal)} overdue` : 'nothing overdue', overdue.length ? 'warn' : '')}
    </div>

    <div class="grid-2">
      <a class="item" href="#/deliveries">
        <div class="item-top"><h3>${icon('truck')} Today's delivery run</h3><span class="pill orange">${plural(run.totals.stops, 'stop')}</span></div>
        <span class="item-sub">${run.groups.map((g) => `${esc(g.zone)} (${g.stops.length})`).join(' · ') || 'No deliveries today'}</span>
      </a>
      <a class="item" href="#/kitchen">
        <div class="item-top"><h3>${icon('bowl')} Kitchen sheet for tomorrow</h3><span class="pill orange">${kitchen.totals.portions} portions</span></div>
        <span class="item-sub">${kitchen.dishes.slice(0, 3).map((d) => `${d.quantity} × ${esc(d.name)}`).join(' · ') || 'Nothing to cook yet'}${kitchen.allergies.length ? ` · ⚠️ ${plural(kitchen.allergies.length, 'allergy note')}` : ''}</span>
      </a>
      <a class="item" href="#/payments">
        <div class="item-top"><h3>${icon('card')} Payments to chase</h3><span class="pill ${overdue.length ? 'warn' : 'on'}">${overdue.length ? `${overdue.length} overdue` : 'All good'}</span></div>
        <span class="item-sub">${rupees(pay.collected.total)} collected in the last 7 days</span>
      </a>
      <a class="item" href="#/subscriptions">
        <div class="item-top"><h3>${icon('calendar')} Subscriptions</h3><span class="pill ${endingSoon.length ? 'warn' : 'on'}">${endingSoon.length ? `${endingSoon.length} ending this week` : `${stats.activeSubscriptions} active`}</span></div>
        <span class="item-sub">${cal.counts.deliveriesInRange} plan deliveries in the next 7 days${cal.counts.paused ? ` · ${cal.counts.paused} paused` : ''}</span>
      </a>
      ${stockAlerts?.low?.length ? `<a class="item" href="#/stock">
        <div class="item-top"><h3>${icon('archive')} Stock running low</h3><span class="pill warn">${plural(stockAlerts.low.length, 'item')}</span></div>
        <span class="item-sub">${stockAlerts.low.slice(0, 4).map((i) => esc(i.name)).join(' · ')}${stockAlerts.low.length > 4 ? ' …' : ''}</span>
      </a>` : ''}
    </div>

    ${plans.length ? `<div class="section-title"><h2>New meal plans waiting for payment</h2><a href="#/subscriptions">All plans</a></div>
    <div class="list" style="margin-bottom:18px">${plans.map(waitingCard).join('')}</div>` : ''}

    <div class="section-title"><h2>New orders waiting for payment</h2><a href="#/orders">All orders</a></div>
    <div class="list">${
      pending.length
        ? pending
            .map((o) => `<div class="item"><div class="item-top"><div><h3>${esc(o.customer.name)}</h3>
              <span class="item-sub">${o.kind === 'SPONSORSHIP' ? `🐾 ${o.communityMeals?.count ?? 0} streetie meals sponsored` : `${esc(fmtDay(o.deliveryDate))} · ${o.items.map((i) => `${i.quantity} × ${esc((i.dish || i.product).name)}`).join(', ')}`}</span></div>
              <div style="text-align:right"><span class="amount">${rupees(o.settlement.totalAmount)}</span><br>${o.invoice ? '<span class="pill">Invoice made</span>' : '<span class="pill s-unsettled">No invoice yet</span>'}</div></div>
              <div class="item-actions"><button class="small primary" data-invoice="${o.id}">🧾 ${o.invoice ? 'Invoice' : 'Send invoice'}</button>
              <button class="small ghost" data-confirm="${o.id}">${icon('check')} ${o.settlement.status === 'SETTLED' ? 'Confirm' : 'Paid · confirm'}</button>
              <a class="btn small ghost" href="#/customer/${o.customer.id}">Customer</a></div></div>`)
            .join('')
        : '<div class="empty"><span>✅</span><p>No new orders waiting.</p></div>'
    }</div>

    <div class="section-title"><h2>Last 7 days</h2><a href="#/sales">Sales</a></div>
    <div class="card">
      <div class="card-head"><div><span class="stat-label">Revenue</span><div class="amount">${rupees(sales.totals.revenue)}</div></div>
      <span class="muted">${plural(sales.totals.orders, 'order')} · ${sales.totals.newCustomers} new customers</span></div>
      ${barChart(sales.daily.map((d) => ({ label: new Date(d.date + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short' }), value: d.revenue })), { height: 120, highlightLast: true })}
    </div>`
  view().querySelectorAll('[data-invoice]').forEach((b) => (b.onclick = () => openInvoice(pending.find((o) => o.id === b.dataset.invoice))))
  bindPlanCards(plans)
  view().querySelectorAll('[data-confirm]').forEach((b) =>
    (b.onclick = () => {
      const o = pending.find((x) => x.id === b.dataset.confirm)
      if (o.settlement.status !== 'SETTLED' && !confirm(`Mark ${rupees(o.settlement.totalAmount)} received by UPI and confirm this order?`)) return
      save(() => confirmPaid(o), 'Confirmed, customer notified')
    }),
  )
}
