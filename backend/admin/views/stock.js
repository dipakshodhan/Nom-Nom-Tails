// Stock: raw ingredients and packaging on hand, each day's cooking taken out automatically from the
// recipes, wastage and counts, low-stock alerts with reorder suggestions.
import {
  $, $$, addDays, api, ask, bindDatePicker, datePicker, empty, esc, fmtDate, fmtDay, fmtTime, icon, openForm, pageHead, plural, refresh, rupees, save, stat, toPaise, todayIST, view,
} from '../lib.js'
import { openDialog, qtyText, rupeeInput, tabs, UNIT_LABELS } from './books-lib.js'
import { openPurchase } from './purchases.js'

let tab = 'items'
let cookDate = ''

export async function stock() {
  if (tab === 'cooking') return cooking()
  if (tab === 'dishes') return dishAmounts()
  const s = await api('/admin/stock')
  const active = s.items.filter((i) => i.isActive)
  const low = active.filter((i) => i.low)
  const head = pageHead('Stock', 'Ingredients and packaging in the kitchen. Each day’s cooking is taken out automatically from the recipes.', `<button id="add-item">${icon('plus')} Add item</button>`)
  if (tab === 'history') {
    view().innerHTML = `${head}${tabBar(low.length)}
      ${s.recent.length ? movesTable(s.recent) : empty('No stock changes yet.', 'box')}`
    bindTabs()
    bindMoves(s.recent)
    $('#add-item').onclick = () => itemForm(s)
    return
  }
  view().innerHTML = `${head}${tabBar(low.length)}
    <div class="stats">
      ${stat('Stock value', rupees(s.totals.value), 'at average purchase price', 'hot')}
      ${stat('Items', s.totals.items)}
      ${stat('Running low', s.totals.low, s.totals.low ? 'order soon' : 'all stocked', s.totals.low ? 'warn' : '')}
    </div>
    ${low.length ? `<div class="card"><div class="card-head"><div><h2>${icon('alert')} Running low</h2>
        <p class="muted" style="margin:4px 0 0">Suggested amounts cover the next 2 days of orders, a week of normal use and your reorder level.</p></div>
        <button id="order-low" class="primary">${icon('plus')} Order these</button></div>
      <div class="table-wrap stack"><table class="sized-table"><thead><tr><th>Item</th><th class="num">On hand</th><th class="num">Lasts</th><th class="num">Suggested order</th><th>Usual supplier</th></tr></thead><tbody>
      ${low.map((i) => `<tr><td data-label="Item"><b>${esc(i.name)}</b></td><td data-label="On hand" class="num">${qtyText(i.onHand, i.unit)}</td><td data-label="Lasts" class="num">${daysLeft(i)}</td>
        <td data-label="Suggested order" class="num"><b>${i.suggestedOrder ? qtyText(i.suggestedOrder, i.unit) : '—'}</b></td><td data-label="Usual supplier">${esc(i.supplier?.name || 'Not set')}</td></tr>`).join('')}
      </tbody></table></div></div>` : ''}
    ${active.length ? `<div class="table-wrap stack"><table><thead><tr><th>Item</th><th class="num">On hand</th><th class="num">Use a day</th><th class="num">Lasts</th><th class="num">Reorder at</th><th class="num">Value</th><th></th></tr></thead><tbody>
      ${active.map((i) => `<tr><td data-label="Item"><a href="#" data-edit="${i.id}"><b>${esc(i.name)}</b></a> ${i.low ? '<span class="pill warn">Low</span>' : ''}<div class="muted">${esc(i.category)}${i.recipeNames.length ? ` · recipe: ${esc(i.recipeNames.join(', '))}` : ''}${i.perDelivery ? ` · ${qtyText(i.perDelivery, i.unit)} per delivery` : ''}</div></td>
        <td data-label="On hand" class="num"><b>${qtyText(i.onHand, i.unit)}</b></td>
        <td data-label="Use a day" class="num">${i.avgDailyUse ? qtyText(i.avgDailyUse, i.unit) : '—'}</td>
        <td data-label="Lasts" class="num">${daysLeft(i)}</td>
        <td data-label="Reorder at" class="num">${i.reorderLevel ? qtyText(i.reorderLevel, i.unit) : '—'}</td>
        <td data-label="Value" class="num">${i.avgCost == null ? '—' : rupees(i.value)}</td>
        <td><div class="item-actions stock-actions"><button class="small ghost" data-count="${i.id}">Count</button><button class="small ghost" data-waste="${i.id}">Wastage</button>
          <button class="small ghost" data-adjust="${i.id}">Add / remove</button></div></td></tr>`).join('')}
      </tbody></table></div>` : empty('Add your ingredients and packaging to start tracking stock. Enter what you have now as opening stock.', 'box')}
    ${s.items.some((i) => !i.isActive) ? `<p class="muted">Switched off: ${s.items.filter((i) => !i.isActive).map((i) => `<a href="#" data-edit="${i.id}">${esc(i.name)}</a>`).join(', ')}</p>` : ''}`
  bindTabs()
  $('#add-item').onclick = () => itemForm(s)
  $$('[data-edit]').forEach((b) => (b.onclick = (e) => { e.preventDefault(); itemForm(s, s.items.find((i) => i.id === b.dataset.edit)) }))
  $$('[data-count]').forEach((b) => (b.onclick = () => countForm(s.items.find((i) => i.id === b.dataset.count))))
  $$('[data-waste]').forEach((b) => (b.onclick = () => wasteForm(s.items.find((i) => i.id === b.dataset.waste))))
  $$('[data-adjust]').forEach((b) => (b.onclick = () => adjustForm(s.items.find((i) => i.id === b.dataset.adjust))))
  $('#order-low') && ($('#order-low').onclick = () => orderLow(low))
}

const daysLeft = (i) => (i.daysLeft == null ? '—' : i.daysLeft === 0 ? '<span class="down">Out today</span>' : plural(i.daysLeft, 'day'))

function tabBar(lowCount) {
  return tabs([['items', 'Stock', lowCount ? `${lowCount} low` : ''], ['cooking', 'Cooking'], ['dishes', 'Dish amounts'], ['history', 'History']], tab)
}
function bindTabs() {
  $$('[data-tab]').forEach((b) => (b.onclick = () => { tab = b.dataset.tab; refresh() }))
}

// ---- Items ----

function itemForm(s, i = null) {
  const editing = !!i
  const fields = [
    { name: 'name', label: 'Name', value: i?.name, required: true, placeholder: 'e.g. Chicken liver' },
    { name: 'category', label: 'Group', value: i?.category || 'Meat & organs', list: s.categories },
    ...(editing && i.onHand !== 0
      ? [{ type: 'note', label: `Measured in ${UNIT_LABELS[i.unit]}. The unit can’t change once stock is recorded.` }]
      : [{ name: 'unit', label: 'Measured in', type: 'select', value: i?.unit || 'kg', options: s.units.map((u) => ({ value: u, label: UNIT_LABELS[u] })) }]),
    { name: 'recipeNames', label: 'Names in dish recipes (optional)', value: (i?.recipeNames || []).join(', '), placeholder: 'e.g. Boneless chicken cubes', help: 'Separate with commas. Recipe ingredients with this name (or the item’s own name) are taken out of this item when cooked.' },
    { name: 'perDelivery', label: 'Used per delivery bag (packaging)', type: 'number', step: '0.001', min: 0, value: i?.perDelivery || '', inputmode: 'decimal', help: 'e.g. 2 boxes per bag. Leave empty for ingredients.' },
    { name: 'reorderLevel', label: 'Warn me when it drops to', type: 'number', step: '0.001', min: 0, value: i?.reorderLevel || '', inputmode: 'decimal' },
    { name: 'reorderQty', label: 'Usual order amount (optional)', type: 'number', step: '0.001', min: 0, value: i?.reorderQty || '', inputmode: 'decimal' },
    { name: 'supplierId', label: 'Usual supplier', type: 'select', value: i?.supplier?.id || '', options: [{ value: '', label: 'Not set' }, ...s.suppliers.map((x) => ({ value: x.id, label: x.name }))] },
    { name: 'lastPrice', label: 'Price per unit before GST (₹)', type: 'number', step: '0.01', min: 0, value: rupeeInput(i?.lastPrice), inputmode: 'decimal', help: 'Updated automatically from supplier bills.' },
    { name: 'gstRate', label: 'GST % on this item', type: 'number', step: '0.01', min: 0, value: i?.gstRate ?? 0, inputmode: 'decimal' },
    ...(editing
      ? [{ name: 'isActive', label: 'In use', type: 'checkbox', value: i.isActive }]
      : [
          { name: 'openingStock', label: 'How much is in the kitchen now', type: 'number', step: '0.001', min: 0, inputmode: 'decimal' },
          { name: 'openingDate', label: 'Counted on', type: 'date', value: todayIST() },
        ]),
  ]
  openForm(editing ? `Edit ${i.name}` : 'Add stock item', fields, editing ? 'Save' : 'Add item').then((v) => {
    if (!v) return
    const num = (x) => (x === '' || x == null ? undefined : Number(x))
    const body = {
      name: v.name,
      category: v.category,
      ...(v.unit ? { unit: v.unit } : {}),
      recipeNames: v.recipeNames.split(',').map((x) => x.trim()).filter(Boolean),
      perDelivery: num(v.perDelivery) ?? 0,
      reorderLevel: num(v.reorderLevel) ?? 0,
      reorderQty: num(v.reorderQty) ?? null,
      supplierId: v.supplierId || null,
      lastPrice: v.lastPrice === '' ? null : toPaise(v.lastPrice),
      gstRate: num(v.gstRate) ?? 0,
      ...(editing ? { isActive: v.isActive } : { openingStock: num(v.openingStock), openingDate: v.openingDate || undefined }),
    }
    save(() => api(editing ? `/admin/stock/items/${i.id}` : '/admin/stock/items', { method: editing ? 'PATCH' : 'POST', body }), editing ? 'Saved' : 'Item added')
  })
}

function countForm(i) {
  openForm(`Count ${i.name}`, [
    { type: 'note', label: `The app thinks there is ${qtyText(i.onHand, i.unit)}. Enter what you actually counted and the difference is recorded.` },
    { name: 'qty', label: `Counted (${UNIT_LABELS[i.unit]})`, type: 'number', step: '0.001', min: 0, required: true, inputmode: 'decimal' },
    { name: 'date', label: 'Counted on', type: 'date', value: todayIST() },
    { name: 'note', label: 'Note (optional)' },
  ], 'Save count').then((v) => v && save(() => api('/admin/stock/moves', { method: 'POST', body: { itemId: i.id, kind: 'COUNT', qty: Number(v.qty), date: v.date, note: v.note } }), 'Count saved'))
}

function wasteForm(i) {
  openForm(`Wastage: ${i.name}`, [
    { name: 'qty', label: `How much was thrown away (${UNIT_LABELS[i.unit]})`, type: 'number', step: '0.001', min: 0, required: true, inputmode: 'decimal' },
    { name: 'note', label: 'Why', list: ['Spoilt', 'Expired', 'Dropped', 'Burnt', 'Returned by customer'], placeholder: 'e.g. Spoilt' },
    { name: 'date', label: 'Date', type: 'date', value: todayIST() },
  ], 'Record wastage').then((v) => v && save(() => api('/admin/stock/moves', { method: 'POST', body: { itemId: i.id, kind: 'WASTAGE', qty: Number(v.qty), date: v.date, note: v.note } }), 'Wastage recorded'))
}

function adjustForm(i) {
  openForm(`Change stock: ${i.name}`, [
    { name: 'kind', label: 'What happened', type: 'select', value: 'ADD', options: [{ value: 'ADD', label: 'Add stock (no bill, e.g. bought with cash)' }, { value: 'REMOVE', label: 'Take out stock (used outside cooking)' }, { value: 'OPENING', label: 'Opening stock' }] },
    { name: 'qty', label: `Amount (${UNIT_LABELS[i.unit]})`, type: 'number', step: '0.001', min: 0, required: true, inputmode: 'decimal' },
    { name: 'unitCost', label: 'Price per unit for opening stock (₹, optional)', type: 'number', step: '0.01', min: 0, inputmode: 'decimal' },
    { name: 'date', label: 'Date', type: 'date', value: todayIST() },
    { name: 'note', label: 'Note (optional)' },
    { type: 'note', label: 'Bought from a supplier with a bill? Enter the bill under Purchasing instead, so it counts in your accounts.' },
  ], 'Save').then((v) => v && save(() => api('/admin/stock/moves', { method: 'POST', body: { itemId: i.id, kind: v.kind, qty: Number(v.qty), date: v.date, note: v.note, unitCost: v.unitCost === '' ? null : toPaise(v.unitCost) } })))
}

function orderLow(low) {
  // One purchase order per usual supplier; items without one go on the first.
  const groups = new Map()
  for (const i of low) {
    const key = i.supplier?.id || ''
    groups.set(key, [...(groups.get(key) || []), i])
  }
  const [first] = [...groups.entries()].sort((a, b) => (a[0] ? 0 : 1) - (b[0] ? 0 : 1))
  const [supplierId, items] = first
  openPurchase({ status: 'ORDERED', supplierId, lines: items.map((i) => ({ itemId: i.id, qty: i.suggestedOrder || i.reorderQty || 1, unitPrice: i.lastPrice || 0, gstRate: i.gstRate })) })
  if (groups.size > 1) setTimeout(() => alertMsg(`${plural(groups.size - 1, 'more supplier')} also has low items. Order those next.`), 50)
}
const alertMsg = (m) => { const e = $('#dialog-error'); if (e) e.textContent = m }

// ---- History ----

function movesTable(list) {
  return `<div class="table-wrap stack"><table><thead><tr><th>Date</th><th>Item</th><th>What</th><th class="num">Change</th><th>Note</th><th></th></tr></thead><tbody>
    ${list.map((m) => `<tr><td data-label="Date">${esc(fmtDate(m.date))}</td><td data-label="Item"><b>${esc(m.item)}</b></td>
      <td data-label="What">${esc(m.label)}${m.purchaseNumber ? ` · ${esc(m.purchaseNumber)}` : ''}${m.by ? `<div class="muted">${esc(m.by)}</div>` : ''}</td>
      <td data-label="Change" class="num"><b class="${m.qty < 0 ? 'down' : 'up'}">${m.qty > 0 ? '+' : '−'}${qtyText(Math.abs(m.qty), m.unit)}</b></td>
      <td data-label="Note">${esc(m.note)}</td>
      <td>${['OPENING', 'WASTAGE', 'ADJUST'].includes(m.kind) ? `<button class="small ghost" data-del-move="${m.id}">Undo</button>` : ''}</td></tr>`).join('')}
    </tbody></table></div>`
}
function bindMoves() {
  $$('[data-del-move]').forEach((b) => (b.onclick = () => {
    if (ask('Undo this stock change?')) save(() => api(`/admin/stock/moves/${b.dataset.delMove}`, { method: 'DELETE' }), 'Undone')
  }))
}

// ---- Cooking: a day's usage ----

async function cooking() {
  cookDate ||= addDays(todayIST(), -1)
  const c = await api(`/admin/stock/cooking?date=${cookDate}`)
  const used = new Map(c.used.map((u) => [u.itemId, u.qty]))
  const planned = new Map(c.planned.map((l) => [l.itemId, l]))
  const ids = [...new Set([...c.planned.map((l) => l.itemId), ...c.used.map((u) => u.itemId)])]
  const itemById = new Map(c.items.map((i) => [i.id, i]))
  const status = c.recorded
    ? c.recorded.auto
      ? '<span class="pill on">Taken out automatically</span>'
      : `<span class="pill on">Recorded${c.recorded.by ? ` by ${esc(c.recorded.by)}` : ''}</span>`
    : c.date < todayIST()
      ? '<span class="pill">Not taken out yet</span>'
      : '<span class="pill">Not cooked yet</span>'
  const row = (id) => {
    const it = itemById.get(id) || { name: planned.get(id)?.name || 'Removed item', unit: planned.get(id)?.unit || '' }
    const p = planned.get(id)
    const value = c.recorded ? (used.get(id) ?? 0) : (p?.qty ?? 0)
    return `<tr data-row="${id}"><td><b>${esc(it.name)}</b>${p ? `<div class="muted">${esc(p.sources.join(', '))}</div>` : ''}</td>
      <td class="num">${p ? qtyText(p.qty, it.unit) : '—'}</td>
      <td class="num"><input type="number" step="0.001" min="0" inputmode="decimal" value="${value}" style="max-width:120px;text-align:right" aria-label="Used of ${esc(it.name)}"> ${esc(it.unit)}</td></tr>`
  }
  view().innerHTML = `${pageHead('Stock', 'What each delivery day’s cooking took out of stock.')}${tabBar(0)}
    ${datePicker('cdate', c.date)}
    <div class="card"><div class="card-head"><div><h2>Cooking for ${esc(fmtDay(c.date))} ${status}</h2>
      <p class="muted" style="margin:4px 0 0">${plural(c.deliveries, 'delivery', 'deliveries')}. ${esc(c.autoFrom)}${c.recorded && !c.recorded.auto ? ` Saved ${esc(fmtTime(c.recorded.at))}.` : ''}</p></div></div>
      ${ids.length || c.items.length ? `<div class="table-wrap"><table class="sized-table" id="cook-table"><thead><tr><th>Item</th><th class="num">From recipes</th><th class="num">Actually used</th></tr></thead><tbody>
        ${ids.map(row).join('')}</tbody></table></div>
        <div class="item-actions" style="margin-top:10px">
          <select id="add-line" aria-label="Add another item"><option value="">+ Add another item…</option>${c.items.filter((i) => !ids.includes(i.id)).map((i) => `<option value="${i.id}">${esc(i.name)}</option>`).join('')}</select>
          <span style="flex:1"></span>
          ${c.recorded ? '<button class="ghost" id="reset">Use recipe amounts</button>' : ''}
          <button class="primary" id="save-cook">${icon('check')} ${c.recorded ? 'Save changes' : 'Take out of stock'}</button>
        </div>` : empty('Add stock items first.', 'box')}
    </div>
    ${c.unmatched.length ? `<div class="callout warn">${icon('alert')}<div><b>Not linked to stock:</b> ${c.unmatched.map((u) => `${esc(u.ingredient)} (${qtyText(Math.round(u.grams), 'g')})`).join(', ')}.
      Edit a stock item and add the recipe name under “Names in dish recipes” to track it.</div></div>` : ''}
    <p class="muted">Normal dishes use the amounts under Dish amounts. Meal plan deliveries count only their packaging, since the kitchen portions them.</p>`
  bindTabs()
  bindDatePicker('cdate', c.date, (d) => { cookDate = d; refresh() })
  const addSel = $('#add-line')
  if (addSel) addSel.onchange = () => {
    const id = addSel.value
    if (!id) return
    const it = itemById.get(id)
    $('#cook-table tbody').insertAdjacentHTML('beforeend', `<tr data-row="${id}"><td><b>${esc(it.name)}</b></td><td class="num">—</td>
      <td class="num"><input type="number" step="0.001" min="0" inputmode="decimal" value="" style="max-width:120px;text-align:right"> ${esc(it.unit)}</td></tr>`)
    addSel.querySelector(`option[value="${id}"]`).remove()
    addSel.value = ''
  }
  $('#save-cook') && ($('#save-cook').onclick = () => {
    const lines = $$('#cook-table [data-row]').map((tr) => ({ itemId: tr.dataset.row, qty: Number(tr.querySelector('input').value || 0) })).filter((l) => l.qty > 0)
    save(() => api(`/admin/stock/cooking/${c.date}`, { method: 'PUT', body: { lines } }), 'Stock updated')
  })
  $('#reset') && ($('#reset').onclick = () => {
    $$('#cook-table [data-row]').forEach((tr) => (tr.querySelector('input').value = planned.get(tr.dataset.row)?.qty ?? 0))
  })
}

// ---- What one portion of each dish uses ----

async function dishAmounts() {
  const d = await api('/admin/stock/dish-usage')
  view().innerHTML = `${pageHead('Stock', 'How much stock one portion of each dish uses, so cooking comes out of stock by itself.')}${tabBar(0)}
    <div class="list">${d.dishes.map((x) => `<div class="item ${x.isActive ? '' : 'done'}"><div class="item-top"><div><h3>${esc(x.name)} ${x.isActive ? '' : '<span class="pill off">Hidden</span>'}</h3>
      <span class="item-sub">${x.sized ? 'Sized by dog weight: uses its recipe from Dishes → Sizes & prices.' : x.usage.length ? 'Per portion: ' + x.usage.map((u) => `${qtyText(u.qty, u.unit)} ${esc(u.name)}`).join(' · ') : 'Not set: portions of this dish don’t take anything out of stock.'}</span></div>
      ${x.sized ? '' : `<button class="small ghost" data-dish="${x.id}">Set amounts</button>`}</div>
      ${x.sized ? `<div class="chips">${x.recipe.map((r) => `<span class="pill ${r.item ? 'on' : 'warn'}">${esc(r.ingredient)} ${r.percent}% → ${r.item ? esc(r.item) : 'not linked'}</span>`).join(' ')}</div>` : ''}
    </div>`).join('') || empty('No dishes yet.', 'bowl')}</div>`
  bindTabs()
  $$('[data-dish]').forEach((b) => (b.onclick = () => dishForm(d.dishes.find((x) => x.id === b.dataset.dish), d.items)))
}

function dishForm(dish, items) {
  const row = (u = {}) => `<div class="recipe-row" style="grid-template-columns:1fr 120px auto">
    <select name="item"><option value="">Choose item…</option>${items.map((i) => `<option value="${i.id}" ${i.id === u.itemId ? 'selected' : ''}>${esc(i.name)} (${esc(i.unit)})</option>`).join('')}</select>
    <input name="qty" type="number" step="0.0001" min="0" inputmode="decimal" value="${u.qty ?? ''}" placeholder="per portion" aria-label="Amount per portion">
    <button type="button" class="small ghost" data-rm>Remove</button></div>`
  openDialog(`${dish.name}: one portion uses`, `<p class="muted" style="margin:0">Amounts are in each item’s own unit, e.g. 0.15 kg chicken.</p>
    <div id="rows">${(dish.usage.length ? dish.usage : [{}]).map(row).join('')}</div><button type="button" class="ghost small" id="add-row">${icon('plus')} Add ingredient</button>`, {
    onOpen: (form) => {
      form.querySelector('#add-row').onclick = () => form.querySelector('#rows').insertAdjacentHTML('beforeend', row())
      form.addEventListener('click', (e) => { if (e.target.closest('[data-rm]')) e.target.closest('.recipe-row').remove() })
    },
    onSubmit: (form) => {
      const lines = $$('.recipe-row', form)
        .map((r) => ({ itemId: r.querySelector('[name=item]').value, qty: Number(r.querySelector('[name=qty]').value) }))
        .filter((l) => l.itemId && l.qty > 0)
      return api(`/admin/stock/dish-usage/${dish.id}`, { method: 'PUT', body: { lines } })
    },
  })
}
