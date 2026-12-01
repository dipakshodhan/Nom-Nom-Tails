// Kitchen sheet: total portions per dish for one delivery date, printable each night.
import { addDays, api, bindDatePicker, datePicker, empty, esc, fmtDay, icon, pageHead, plural, todayIST, view } from '../lib.js'

let date = ''

export async function kitchen() {
  date ||= addDays(todayIST(), 1)
  const k = await api(`/admin/kitchen?date=${date}`)
  view().innerHTML = `${pageHead('Kitchen sheet', 'Everything to cook for one delivery day.', `<button class="ghost" id="print">${icon('printer')} Print</button>`)}
    <h1 class="print-only">Kitchen sheet · ${esc(fmtDay(k.date))}</h1>
    ${datePicker('kdate', k.date)}
    <div class="stats">
      <div class="stat hot"><span class="stat-label">Portions</span><b>${k.totals.portions}</b><span class="stat-note">from ${plural(k.totals.orders, 'order')}</span></div>
      <div class="stat"><span class="stat-label">Meal plan deliveries</span><b>${k.totals.subscriptionDeliveries}</b></div>
    </div>
    ${k.allergies.length ? `<div class="callout warn">${icon('alert')}<div><b>Allergy check:</b> ${k.allergies.map((a) => `${esc(a.pet)} (${esc(a.owner)}) can't have ${esc(a.allergies.join(', '))}`).join('; ')}.</div></div>` : ''}
    <div class="grid-2">
      <div class="card"><h2>Dishes to cook</h2>
        ${k.dishes.length ? `<div class="dish-list">${k.dishes.map((d) => {
          const pct = d.dailyCapacity ? Math.min(100, Math.round((d.quantity / d.dailyCapacity) * 100)) : 0
          return `<div class="dish-row"><div class="dish-qty">${d.quantity}</div><div style="flex:1"><h3>${esc(d.name)}</h3>
            <span class="muted">${plural(d.orders, 'order')}${d.dailyCapacity ? ` · ${d.quantity} of ${d.dailyCapacity} daily limit` : ''}</span>
            ${d.dailyCapacity ? `<div class="cap ${pct >= 100 ? 'full' : ''}"><div style="width:${pct}%"></div></div>` : ''}</div></div>`
        }).join('')}</div>` : empty('No one-off orders for this day yet.', '🍲')}
      </div>
      <div class="card"><h2>Meal plan deliveries</h2>
        ${k.plans.length ? `<div class="dish-list">${k.plans.map((p) => `<div class="dish-row"><div class="dish-qty">${p.deliveries}</div><div><h3>${esc(p.name)}</h3>
          <span class="muted">${p.dishes.length ? `Includes ${esc(p.dishes.join(', '))}` : 'No dishes set on this plan'}</span></div></div>`).join('')}</div>`
          : empty('No subscription deliveries this day.', '📅')}
        <p class="muted" style="margin:10px 0 0">Portion size per plan delivery is up to the kitchen, so plan deliveries aren't added to the dish totals.</p>
      </div>
    </div>
    <div class="section-title"><h2>Packing list</h2><span class="muted">${plural(k.packing.length, 'bag')}</span></div>
    ${k.packing.length ? `<div class="table-wrap stack"><table><thead><tr><th>Customer</th><th>Pincode</th><th>What goes in the bag</th><th>Note</th></tr></thead><tbody>
      ${k.packing.map((p) => `<tr><td data-label="Customer"><b>${esc(p.customer)}</b>${p.kind === 'subscription' ? ' <span class="pill">Plan</span>' : ''}</td>
        <td data-label="Pincode">${esc(p.pincode)}</td><td data-label="Items">${p.items.map(esc).join('<br>')}</td><td data-label="Note">${esc(p.note)}</td></tr>`).join('')}
      </tbody></table></div>` : empty('Nothing to pack.', '🛍️')}`
  bindDatePicker('kdate', k.date, (d) => { date = d; kitchen() })
  document.getElementById('print').onclick = () => window.print()
}
