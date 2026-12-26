// Community food: recipes & costs (items, ingredients, vessels, reminder message) and the dashboard.
import { api, barChart, esc, fmtDay, icon, isOwner, openForm, pageHead, refresh, save, stat, view } from '../lib.js'
import { bindMonthPicker, curMonth, dialogForm, kg, money, monthLabel, monthPicker, num, qty, shortMonth, toPaise, val } from './cf-lib.js'

export async function cfRecipes() {
  const r = await api('/admin/community/recipes')
  const ing = new Map(r.ingredients.map((g) => [g.id, g]))
  const oc = r.settings.otherCosts
  view().innerHTML = `${pageHead('Recipes & costs', 'Each item’s base recipe, what ingredients cost, and the kitchen settings. Production, purchasing and the dashboard all work from these.')}
    <div class="grid-2">${r.items.map((i) => `<div class="card"><div class="spot-head"><div><h2>${esc(i.name)}</h2><span class="muted">${esc(i.chickenNote)} · ${money(i.pricePaise)}/kg usual price · ingredients ${money(i.costPerKgPaise)}/kg</span></div>
      <button class="small ghost" data-item="${esc(i.id)}">Edit</button></div>
      <table class="rows"><thead><tr><th>Base recipe for ${num(i.baseKg)} kg</th><th class="num">Qty</th></tr></thead><tbody>
      ${i.recipe.map((l) => `<tr><td>${esc(ing.get(l.ingredientId)?.name ?? '?')}</td><td class="num">${qty(l.qty, ing.get(l.ingredientId)?.unit ?? '')}</td></tr>`).join('')}</tbody></table>
      <p class="muted" style="margin:6px 0 0">${i.batchKg ? `Cooked separately, up to ${num(i.batchKg)} kg a batch` : `${i.ownVessel ? 'Cooks in its own vessel. ' : ''}Chicken pieces per kg: ${i.piecesPerKg ? num(i.piecesPerKg) : '<b>not set</b> (packing sheets hide piece counts)'}`}</p></div>`).join('')}</div>
    <div class="grid-2" style="margin-top:14px">
      <div class="card"><div class="spot-head"><h2>Ingredients</h2><button class="small ghost" id="adding">${icon('plus')} Add</button></div>
        <table class="rows"><thead><tr><th>Ingredient</th><th class="num">Cost</th><th class="num">Buy ahead</th><th></th></tr></thead><tbody>
        ${r.ingredients.map((g) => `<tr><td><b>${esc(g.name)}</b>${g.trackStock ? '' : ' <span class="muted">(no stock)</span>'}${g.isActive ? '' : ' <span class="pill off">Off</span>'}</td><td class="num">${money(g.costPaise)}/${esc(g.unit)}</td>
          <td class="num">${g.buyDays ? `${g.buyDays} day${g.buyDays === 1 ? '' : 's'}` : '—'}</td><td class="num"><button class="small ghost" data-ing="${esc(g.id)}">Edit</button></td></tr>`).join('')}</tbody></table></div>
      <div class="card" style="display:grid;gap:12px"><h2>Kitchen settings</h2>
        <table class="rows"><tr><td>Shared vessels (${esc(r.items.filter((i) => i.isActive && !i.batchKg && !i.ownVessel).map((i) => i.shortName).join(', '))})</td><td class="num">${r.settings.vessels.count} × up to ${num(r.settings.vessels.capacityKg)} kg</td></tr>
          ${r.items.filter((i) => i.isActive && !i.batchKg && i.ownVessel).map((i) => `<tr><td>${esc(i.shortName)} vessel</td><td class="num">1 × up to ${num(r.settings.vessels.capacityKg)} kg</td></tr>`).join('')}
          <tr><td>Packaging per kg</td><td class="num">${money(oc.packagingPaise)}</td></tr><tr><td>Firewood per kg</td><td class="num">${money(oc.fuelPaise)}</td></tr>
          <tr><td>Other costs per kg</td><td class="num">${money(oc.miscPaise)}</td></tr></table>
        ${isOwner() ? `<div class="item-actions"><button class="small ghost" id="kset">Edit kitchen settings</button><button class="small ghost" id="rem">${icon('message')} Edit reminder message</button></div>` : ''}
        <h2>Quick calculator</h2>
        <div class="row-2"><label>Item<select id="calc-item">${r.items.map((i) => `<option value="${esc(i.id)}">${esc(i.name)}</option>`).join('')}</select></label><label>Kg<input id="calc-kg" type="number" min="0" step="0.5" value="10" inputmode="decimal"></label></div>
        <table class="rows" id="calc-out"></table></div>
    </div>`
  const calc = () => {
    const i = r.items.find((x) => x.id === document.getElementById('calc-item').value)
    const k = Number(document.getElementById('calc-kg').value || 0)
    document.getElementById('calc-out').innerHTML = i.recipe.map((l) => `<tr><td>${esc(ing.get(l.ingredientId)?.name ?? '')}</td><td class="num"><b>${qty((l.qty * k) / i.baseKg, ing.get(l.ingredientId)?.unit ?? '')}</b></td></tr>`).join('')
  }
  document.getElementById('calc-item').onchange = calc
  document.getElementById('calc-kg').oninput = calc
  calc()
  view().querySelectorAll('[data-item]').forEach((b) => (b.onclick = () => itemForm(r, r.items.find((i) => i.id === b.dataset.item))))
  view().querySelectorAll('[data-ing]').forEach((b) => (b.onclick = () => ingredientForm(r.ingredients.find((g) => g.id === b.dataset.ing))))
  document.getElementById('adding').onclick = () => ingredientForm()
  if (!isOwner()) return
  document.getElementById('kset').onclick = async () => {
    const v = await openForm('Kitchen settings', [
      { name: 'count', label: 'Shared vessels used each day', type: 'number', value: r.settings.vessels.count, help: 'Items with their own vessel (like Basic) are extra to this.' },
      { name: 'cap', label: 'Most kg one vessel takes', type: 'number', step: '1', value: r.settings.vessels.capacityKg, help: 'If a day needs more, an extra vessel is added.' },
      { name: 'pack', label: 'Packaging cost per kg (₹)', type: 'number', step: '0.01', value: oc.packagingPaise / 100 },
      { name: 'fuel', label: 'Firewood cost per kg (₹)', type: 'number', step: '0.01', value: oc.fuelPaise / 100 },
      { name: 'misc', label: 'Other costs per kg (₹)', type: 'number', step: '0.01', value: oc.miscPaise / 100 },
    ])
    if (v) save(() => api('/admin/community/settings', { method: 'PUT', body: { vessels: { count: Number(v.count), capacityKg: Number(v.cap) }, otherCosts: { packagingPaise: toPaise(v.pack), fuelPaise: toPaise(v.fuel), miscPaise: toPaise(v.misc) } } }))
  }
  document.getElementById('rem').onclick = async () => {
    const v = await openForm('Reminder message', [
      { name: 'template', label: 'Message', type: 'textarea', maxlength: 3000, rows: 14, value: r.settings.reminder.template },
      { name: 'n', type: 'note', label: 'You can use {customer}, {month}, {item_name}, {delivery_area}, {total_kgs}, {price_per_kg}, {food_charges}, {delivery_days}, {delivery_charges}, {balance_brought_forward}, {current_month_due}, {total_due}, {payment_received}, {remaining_balance}, {daily_breakdown}.' },
    ])
    if (v) save(() => api('/admin/community/settings', { method: 'PUT', body: { reminder: { template: v.template } } }))
  }
}

async function itemForm(r, i) {
  const form = await dialogForm(`Edit ${i.name}`, `
    <div class="row-2"><label>Name<input name="name" value="${esc(i.name)}" required></label><label>Short name<input name="short" value="${esc(i.shortName)}" required></label></div>
    <div class="row-3"><label>Chicken share<input name="note" value="${esc(i.chickenNote)}"></label><label>Usual price / kg (₹)<input name="price" type="number" step="0.01" value="${i.pricePaise / 100}"></label>
      <label>Chicken pieces per kg<input name="pieces" type="number" step="0.1" min="0" value="${i.piecesPerKg || ''}" placeholder="not set"></label></div>
    <label>Recipe makes (kg of food)<input name="base" type="number" step="0.001" value="${i.baseKg}"></label>
    <label>Cooked separately: most kg in one batch<input name="batch" type="number" step="0.1" min="0" inputmode="decimal" value="${i.batchKg ?? ''}" placeholder="empty = cooked in the big vessels"></label>
    <label class="check"><input name="own" type="checkbox" ${i.ownVessel ? 'checked' : ''}> Cooks in its own vessel, not mixed with the others</label>
    <label>Cooking steps for the kitchen<textarea name="cook" rows="4" maxlength="1000">${esc(i.cookNote)}</textarea></label>
    <h4 class="form-section">Base recipe</h4>
    ${r.ingredients.filter((g) => g.isActive || i.recipe.some((l) => l.ingredientId === g.id)).map((g) => `<label>${esc(g.name)} (${esc(g.unit)})<input type="number" step="0.0001" min="0" inputmode="decimal" name="q_${esc(g.id)}" value="${i.recipe.find((l) => l.ingredientId === g.id)?.qty ?? ''}"></label>`).join('')}
    <p class="muted">Changing the recipe changes production and purchasing from now on. Bills don't change.</p>`, { wide: true })
  if (!form) return
  const recipe = r.ingredients.map((g) => ({ ingredientId: g.id, qty: val(form, `q_${g.id}`) })).filter((l) => l.qty !== '' && l.qty != null).map((l) => ({ ...l, qty: Number(l.qty) }))
  save(() => api(`/admin/community/items/${i.id}`, { method: 'PATCH', body: {
    name: val(form, 'name'), shortName: val(form, 'short'), chickenNote: val(form, 'note'), pricePaise: toPaise(val(form, 'price')),
    piecesPerKg: Number(val(form, 'pieces') || 0), baseKg: Number(val(form, 'base')), recipe,
    batchKg: Number(val(form, 'batch')) || null, ownVessel: form.elements.own.checked, cookNote: val(form, 'cook'),
  } }))
}

async function ingredientForm(g) {
  const v = await openForm(g ? `Edit ${g.name}` : 'Add ingredient', [
    { name: 'name', label: 'Name', value: g?.name ?? '', required: true },
    { name: 'unit', label: 'Unit', type: 'select', value: g?.unit ?? 'kg', options: ['kg', 'L', 'tbsp', 'pcs'].map((u) => ({ value: u, label: u })) },
    { name: 'cost', label: 'Cost per unit (₹)', type: 'number', step: '0.01', value: g ? g.costPaise / 100 : '' },
    { name: 'buy', label: 'Buy how many days ahead (0 = not bought)', type: 'number', value: g?.buyDays ?? 0 },
    { name: 'track', label: 'Keep track of stock', type: 'checkbox', value: g?.trackStock ?? true },
    ...(g ? [{ name: 'active', label: 'In use', type: 'checkbox', value: g.isActive }] : []),
  ])
  if (!v) return
  const body = { name: v.name, unit: v.unit, costPaise: toPaise(v.cost), buyDays: Number(v.buy || 0), trackStock: v.track, ...(g ? { isActive: v.active } : {}) }
  save(() => api(g ? `/admin/community/ingredients/${g.id}` : '/admin/community/ingredients', { method: g ? 'PATCH' : 'POST', body }))
}

// ================================================================ dashboard

let dashMonth = ''
const COLORS = ['#f48229', '#b3560f', '#3b2a22', '#e9b48a', '#7d6b60', '#1f7a4a']

export async function cfDashboard() {
  dashMonth ||= curMonth()
  const d = await api(`/admin/community/dashboard?month=${dashMonth}`)
  const s = d.stats
  const max = Math.max(1, ...d.trend.map((t) => t.kg))
  const items = d.trend[0]?.byItem.map((x) => x.item) ?? []
  const change = s.prevKg ? Math.round(((s.kg - s.prevKg) / s.prevKg) * 1000) / 10 : null
  view().innerHTML = `${pageHead('Dashboard', 'Community food at a glance: volume, money and what each kg earns.')}
    ${monthPicker('dmonth', dashMonth)}
    <div class="stats">
      ${stat(`${monthLabel(dashMonth)} volume`, kg(s.kg), change == null ? '' : `${change >= 0 ? '+' : ''}${change}% vs last month`, 'hot')}
      ${stat('Average a day', kg(s.avgPerDay), s.peak.date ? `peak ${kg(s.peak.kg)} on ${fmtDay(s.peak.date)}` : '')}
      ${stat('Active feeding spots', String(s.activeSpots), `${s.bills} bills`)}
      ${stat('Collected', s.billedPaise ? `${Math.round((s.receivedPaise / s.billedPaise) * 100)}%` : '—', `${money(s.receivedPaise)} of ${money(s.billedPaise)}`)}
    </div>
    <div class="grid-2">
      <div class="card"><h2>Kg per month by item</h2>
        <div class="stack-bars">${d.trend.map((t) => `<div class="b"><b style="color:var(--cocoa)">${t.kg >= 1000 ? `${num(t.kg / 1000, 1)}t` : num(t.kg, 0)}</b>
          <div class="stack" style="height:${Math.round((t.kg / max) * 150)}px" title="${esc(t.byItem.map((x) => `${x.item}: ${num(x.kg)} kg`).join(', '))}">${t.byItem.map((x, i) => `<div style="flex:${x.kg};background:${COLORS[i % COLORS.length]}"></div>`).join('')}</div>
          <span>${esc(shortMonth(t.month))}</span></div>`).join('')}</div>
        <div class="legend">${items.map((x, i) => `<span><i style="background:${COLORS[i % COLORS.length]}"></i>${esc(x)}</span>`).join('')}</div></div>
      <div class="card"><h2>Kg each day</h2>${barChart(d.daily.map((x) => ({ label: String(Number(x.date.slice(8))), value: x.kg, title: `${fmtDay(x.date)}: ${num(x.kg)} kg` })), { format: (v) => `${num(v, 0)} kg` })}</div>
    </div>
    <div class="card" style="margin-top:14px;padding:12px 10px"><h2 style="padding:0 6px">What each kg earns · ${esc(monthLabel(dashMonth))}</h2><div class="table-wrap"><table class="rows">
      <thead><tr><th>Item</th><th class="num">Kg</th><th class="num">Ingredients / kg</th><th class="num">All costs / kg</th><th class="num">Avg price / kg</th><th class="num">Margin</th><th class="num">Profit</th></tr></thead><tbody>
      ${d.economics.map((e) => `<tr><td><b>${esc(e.item)}</b></td><td class="num">${num(e.kg)}</td><td class="num">${money(e.ingredientPerKgPaise)}</td><td class="num">${money(e.costPerKgPaise)}</td><td class="num">${money(e.avgPricePaise)}</td>
        <td class="num">${e.kg ? `${e.marginPct}%` : '—'}</td><td class="num">${e.kg ? money(e.profitPaise) : '—'}</td></tr>`).join('')}</tbody></table></div>
      <p class="muted" style="margin:8px 6px 0">All costs = ingredients + staff pay ${money(d.labourPerKgPaise)}/kg (this month's payroll ÷ kg) + packaging, firewood and other ${money(d.otherPerKgPaise)}/kg.</p></div>
    <div class="grid-2" style="margin-top:14px">
      <div class="card"><h2>Profit and loss · ${esc(monthLabel(dashMonth))}</h2><table class="rows">
        <tr><td>Food sales</td><td class="num">${money(d.pnl.salesPaise)}</td></tr><tr><td>Ingredients, packaging, firewood, other</td><td class="num">−${money(d.pnl.ingredientsPaise)}</td></tr>
        <tr><td>Staff payroll</td><td class="num">−${money(d.pnl.payrollPaise)}</td></tr>
        <tr><td><b>Net profit</b></td><td class="num"><b>${money(d.pnl.profitPaise)}${d.pnl.salesPaise ? ` · ${Math.round((d.pnl.profitPaise / d.pnl.salesPaise) * 1000) / 10}%` : ''}</b></td></tr></table></div>
      <div class="card"><h2>Biggest customers</h2>${d.top.length ? `<table class="rows">${d.top.map((t) => `<tr><td>${esc(t.name)}</td><td class="num">${kg(t.kg)}</td></tr>`).join('')}</table>` : '<p class="muted">No deliveries this month.</p>'}</div>
    </div>`
  bindMonthPicker('dmonth', dashMonth, (m) => { dashMonth = m; refresh() })
}
