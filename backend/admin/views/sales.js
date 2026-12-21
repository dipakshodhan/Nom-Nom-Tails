// Sales dashboard: revenue by day and week, top dishes, repeat customers and orders by area.
import { api, barChart, empty, esc, pageHead, plural, rankBars, refresh, rupees, stat, view } from '../lib.js'

let days = 30
let by = 'day'

function change(now, before) {
  if (!before) return now ? '<span class="up">new</span>' : ''
  const pct = Math.round(((now - before) / before) * 100)
  return `<span class="${pct >= 0 ? 'up' : 'down'}">${pct >= 0 ? '▲' : '▼'} ${Math.abs(pct)}%</span> vs previous ${days} days`
}

export async function sales() {
  const s = await api(`/admin/sales?days=${days}`)
  const t = s.totals
  const series = by === 'week'
    ? s.weekly.map((w) => ({ label: new Date(w.weekStart + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }), value: w.revenue, title: `Week of ${w.weekStart}: ${rupees(w.revenue)} from ${plural(w.orders, 'order')}` }))
    : s.daily.map((d) => ({ label: new Date(d.date + 'T00:00:00').toLocaleDateString('en-IN', days <= 7 ? { weekday: 'short' } : { day: 'numeric', month: 'short' }), value: d.revenue, title: `${d.date}: ${rupees(d.revenue)} from ${plural(d.orders, 'order')}` }))
  view().innerHTML = `${pageHead('Sales', 'Food sales from orders that were not cancelled, by the day they were placed. Kindness contributions are left out.')}
    <div class="chips">${[[7, '7 days'], [30, '30 days'], [90, '90 days'], [365, '12 months']].map(([v, l]) => `<button class="chip ${v === days ? 'on' : ''}" data-days="${v}">${l}</button>`).join('')}</div>
    <div class="stats">
      ${stat('Revenue', rupees(t.revenue), change(t.revenue, t.previousRevenue), 'hot')}
      ${stat('Orders', t.orders, `avg ${rupees(t.averageOrder)}`)}
      ${stat('Repeat customers', `${t.repeatRate}%`, `${t.repeatBuyers} of ${plural(t.buyers, 'buyer')} ordered again`)}
      ${stat('New customers', t.newCustomers, t.newSubscriptions ? `${plural(t.newSubscriptions, 'new plan')} · ${rupees(t.subscriptionRevenue)}` : 'signed up')}
    </div>
    <div class="card"><div class="card-head"><h2>Revenue by ${by}</h2>
      <div class="chips" style="margin:0"><button class="chip ${by === 'day' ? 'on' : ''}" data-by="day">Day</button><button class="chip ${by === 'week' ? 'on' : ''}" data-by="week">Week</button></div></div>
      ${t.revenue ? barChart(series, { height: 170, highlightLast: true }) : empty('No sales in this period yet.', 'chart')}
    </div>
    <div class="grid-2">
      <div class="card"><h2>Top dishes</h2>${s.topDishes.length ? rankBars(s.topDishes.map((d) => ({ label: d.name, value: d.revenue, note: `${d.quantity} sold` }))) : '<p class="muted">No dishes sold yet.</p>'}</div>
      <div class="card"><h2>Orders by area</h2>${s.areas.length ? rankBars(s.areas.map((a) => ({ label: `${a.area} (${a.pincode})`, value: a.revenue, note: `${plural(a.orders, 'order')} · ${a.zone}` }))) : '<p class="muted">No orders yet.</p>'}</div>
    </div>
    ${t.subscriptionRevenue ? `<p class="muted">Meal plan sign-ups in this period are worth ${rupees(t.subscriptionRevenue)} and are counted separately from the revenue above.</p>` : ''}`
  view().querySelectorAll('[data-days]').forEach((b) => (b.onclick = () => { days = Number(b.dataset.days); by = days > 60 ? 'week' : 'day'; refresh() }))
  view().querySelectorAll('[data-by]').forEach((b) => (b.onclick = () => { by = b.dataset.by; refresh() }))
}
