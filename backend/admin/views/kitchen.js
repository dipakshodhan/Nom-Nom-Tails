// Kitchen sheet: total portions per dish for one delivery date, shared as a PDF each night.
import { kitchenSimple, simpleOn, viewSwitch, bindViewSwitch } from './simple.js'
import { addDays, api, bindDatePicker, bindSharePdf, datePicker, empty, esc, fmtDay, icon, pageHead, plural, sharePdfButton, todayIST, view } from '../lib.js'

let date = ''

/** 1234 g → 1.23 kg; under a kilo stays in grams. */
const kg = (g) => (g >= 1000 ? `${(g / 1000).toLocaleString('en-IN', { maximumFractionDigits: 2 })} kg` : `${g} g`)
/** Water is measured in millilitres (1234 ml → 1.23 L), everything else by weight. */
const amt = (v, unit) => (unit === 'ml' ? (v >= 1000 ? `${(v / 1000).toLocaleString('en-IN', { maximumFractionDigits: 2 })} L` : `${v} ml`) : kg(v))
/** Recipe lines split into the gravy recipe and the rice recipe (older servers send one flat list). */
const partsOf = (parts, lines) => parts?.length ? parts : lines.length ? [{ part: 'GRAVY', label: 'Recipe', lines }] : []
/** "Makes 245 g cooked broken rice": the result of raw rice + water, not something to weigh. */
const nameOf = (i) => (i.makes ? `<span class="muted">Makes: ${esc(i.name.toLowerCase())}</span>` : esc(i.name))
const partSum = (lines, key) => lines.filter((l) => l.unit !== 'ml' && !l.makes).reduce((n, l) => n + l[key], 0)

export async function kitchen() {
  date ||= addDays(todayIST(), 1)
  const k = await api(`/admin/kitchen?date=${date}`)
  if (simpleOn()) return kitchenSimple(k, (d) => { date = d; kitchen() }, [`/admin/kitchen.pdf?date=${k.date}`, `kitchen-sheet-${k.date}.pdf`, `Kitchen sheet · ${fmtDay(k.date)}`])
  view().innerHTML = `${pageHead('Kitchen sheet', 'Everything to cook for one delivery day.', viewSwitch() + sharePdfButton('share-pdf'))}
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
        }).join('')}</div>` : empty('No one-off orders for this day yet.', 'bowl')}
      </div>
      <div class="card"><h2>Meal plan deliveries</h2>
        ${k.plans.length ? `<div class="dish-list">${k.plans.map((p) => `<div class="dish-row"><div class="dish-qty">${p.deliveries}</div><div><h3>${esc(p.name)}</h3>
          <span class="muted">${p.dishes.length ? `Includes ${esc(p.dishes.join(', '))}` : 'No dishes set on this plan'}</span></div></div>`).join('')}</div>`
          : empty('No subscription deliveries this day.', 'calendar')}
        <p class="muted" style="margin:10px 0 0">Portion size per meal plan delivery is up to the kitchen, so plan deliveries aren't added to the dish totals. Sized dishes are worked out below.</p>
      </div>
    </div>
    ${k.sized?.length ? `<div class="section-title"><h2>Sized meals</h2><span class="muted">${plural(k.sized.reduce((n, r) => n + r.meals, 0), 'meal')} by dog weight</span></div>
    <div class="grid-2">
      <div class="card"><h2>Meals to portion</h2>
        <div class="table-wrap"><table class="sized-table"><thead><tr><th>Size</th><th>Style</th><th>Meals</th><th>g each</th><th>Total</th></tr></thead><tbody>
        ${k.sized.map((r) => `<tr><td><b>${esc(r.size)}</b><div class="muted">${esc(r.dish)}</div></td><td>${esc(r.style)}${r.addons ? `<div class="muted">+ ${esc(r.addons)}</div>` : ''}</td><td class="num">${r.meals}</td><td class="num">${r.mealGrams} g</td><td class="num">${kg(r.totalGrams)}</td></tr>`).join('')}
        </tbody></table></div>
        <p class="muted" style="margin:10px 0 0">Trial days and daily subscriptions together. Each delivery is all of that day's meals.</p>
      </div>
      <div class="card"><h2>Raw ingredients to weigh</h2>
        ${k.ingredients.length ? partsOf(k.ingredientParts, k.ingredients).map((g) => `<div class="table-wrap"><table class="sized-table">
          <thead><tr><th>${esc(g.label)}</th><th class="num" style="text-transform:none">${kg(Math.round(partSum(g.lines, 'grams')))} raw</th></tr></thead>
          <tbody>${g.lines.map((i) => `<tr><td>${nameOf(i)}</td><td class="num">${i.makes ? amt(i.grams, i.unit) : `<b>${amt(i.grams, i.unit)}</b>`}</td></tr>`).join('')}</tbody></table></div>`).join('')
          : '<p class="muted">Add the recipe under Dishes → Sizes &amp; prices to see quantities here.</p>'}
        <p class="muted" style="margin:10px 0 0">From the recipe percentages. Gravy and rice are cooked apart, each with its own water. Rice only counts for gravy + rice meals.</p>
      </div>
    </div>` : ''}
    ${k.batches?.length ? `<div class="section-title"><h2>Recipe for each order</h2><span class="muted">${plural(k.batches.length, 'bag')} to cook</span></div>
    <div class="batch-grid">${k.batches.map((b) => `<div class="card batch">
      <div class="batch-head"><div><h3>${esc(b.customer)} ${b.kind === 'subscription' ? '<span class="pill">Plan</span>' : b.trial ? '<span class="pill orange">Trial</span>' : ''}</h3>
        <span class="muted">${b.dogs.length ? `${esc(b.dogs.join(', '))} · ` : ''}${esc(b.dish)}</span></div>
        <div class="batch-size"><b>${esc(b.size)}</b><span>${esc(b.style)} · ${b.meals} × ${b.mealGrams} g</span></div></div>
      ${b.hasRecipe ? partsOf(b.parts, b.ingredients).map((g) => `<table class="sized-table"><thead><tr><th>${esc(g.label)} (raw)</th><th class="num">Per meal</th><th class="num">Total</th></tr></thead><tbody>
        ${g.lines.map((i) => `<tr><td>${nameOf(i)}</td><td class="num">${i.perMeal} ${i.unit === 'ml' ? 'ml' : 'g'}</td><td class="num"><b>${amt(i.total, i.unit)}</b></td></tr>`).join('')}
      </tbody></table>`).join('') : '<p class="muted">No recipe set for this dish. Add it under Dishes → Sizes &amp; prices.</p>'}
      ${b.addons?.length ? `<div class="batch-addons"><b>Add-ons:</b> ${b.addons.map((a) => `${esc(a.name)}${a.total ? ` (${a.perMeal} g × ${b.meals} = <b>${kg(a.total)}</b> ${esc(a.ingredient)})` : ''}`).join('; ')}</div>` : ''}
    </div>`).join('')}</div>` : ''}
    ${k.addons?.length ? `<div class="section-title"><h2>Add-ons</h2><span class="muted">Extras customers picked</span></div>
    <div class="grid-2">
      <div class="card"><h2>Add-ons to prepare</h2>
        <div class="table-wrap"><table class="sized-table"><thead><tr><th>Add-on</th><th class="num">How many</th><th class="num">Total</th></tr></thead><tbody>
        ${k.addons.map((a) => `<tr><td><b>${esc(a.name)}</b><div class="muted">${esc(a.dish)}</div></td><td class="num">${a.count} ${a.perMeal ? (a.count === 1 ? 'meal' : 'meals') : (a.count === 1 ? 'portion' : 'portions')}</td><td class="num">${a.grams ? kg(a.grams) : '<span class="muted">—</span>'}</td></tr>`).join('')}
        </tbody></table></div>
      </div>
      <div class="card"><h2>Extra ingredients to weigh</h2>
        ${k.addonIngredients.length ? `<div class="table-wrap"><table class="sized-table"><tbody>${k.addonIngredients.map((i) => `<tr><td>${esc(i.name)}</td><td class="num"><b>${kg(i.grams)}</b></td></tr>`).join('')}</tbody></table></div>`
          : '<p class="muted">Add grams to an add-on under Dishes → Add-ons to see quantities here.</p>'}
        <p class="muted" style="margin:10px 0 0">On top of the recipes above.</p>
      </div>
    </div>` : ''}
    <div class="section-title"><h2>Packing list</h2><span class="muted">${plural(k.packing.length, 'bag')}</span></div>
    ${k.packing.length ? `<div class="table-wrap stack"><table><thead><tr><th>Customer</th><th>Pincode</th><th>What goes in the bag</th><th>Note</th></tr></thead><tbody>
      ${k.packing.map((p) => `<tr><td data-label="Customer"><b>${esc(p.customer)}</b>${p.kind === 'subscription' ? ' <span class="pill">Plan</span>' : ''}</td>
        <td data-label="Pincode">${esc(p.pincode)}</td><td data-label="Items">${p.items.map(esc).join('<br>')}</td><td data-label="Note">${esc(p.note)}</td></tr>`).join('')}
      </tbody></table></div>` : empty('Nothing to pack.', 'cart')}`
  bindDatePicker('kdate', k.date, (d) => { date = d; kitchen() })
  bindViewSwitch()
  bindSharePdf('share-pdf', `/admin/kitchen.pdf?date=${k.date}`, `kitchen-sheet-${k.date}.pdf`, `Kitchen sheet · ${fmtDay(k.date)}`)
}
