// Menu and setup: dishes (with daily capacity), meal plans, delivery areas, kindness campaigns,
// announcements and CSV exports.
import { editDishSeo } from './seo.js'
import { $, $$, addDays, api, download, empty, esc, icon, openForm, pageHead, pill, refresh, priceInput, rupees, save, toast, toPricePaise, todayIST, view } from '../lib.js'

const ALLERGENS = ['chicken', 'mutton', 'fish', 'egg', 'dairy', 'wheat', 'rice', 'soy']
const NUTRITION = [
  ['kcalPer100g', 'Calories per 100 g (kcal)'],
  ['proteinPct', 'Protein %'],
  ['fatPct', 'Fat %'],
  ['fibrePct', 'Fibre %'],
  ['moisturePct', 'Moisture %'],
]

// ---- Dishes ----

export async function products() {
  const list = await api('/admin/products')
  const fields = (p = {}) => [
    { name: 'name', label: 'Name', value: p.name, required: true },
    { name: 'description', label: 'Description', type: 'textarea', value: p.description },
    { name: 'price', label: 'Price (₹)', type: 'number', step: '1', min: 0, value: priceInput(p.price), required: true, inputmode: 'decimal' },
    { name: 'dailyCapacity', label: 'Most you can cook per delivery day (empty = no limit)', type: 'number', min: 1, value: p.dailyCapacity ?? '', inputmode: 'numeric', help: 'When orders for a day reach this, customers can’t pick that day for this dish.' },
    { name: 'images', label: 'Photos', type: 'gallery', value: p.images ?? (p.imageUrl ? [{ url: p.imageUrl, alt: '' }] : []), help: 'Customers swipe through these on the dish page. The first is the main photo on menu cards. Square photos look best.' },
    { name: 'sortOrder', label: 'Display order (lower shows first)', type: 'number', value: p.sortOrder ?? 0 },
    { name: 'isActive', label: 'Show on the website', type: 'checkbox', value: p.isActive ?? true },
    { name: 'isCommunityMeal', label: 'Feeds community dogs (counts towards "dogs fed")', type: 'checkbox', value: p.isCommunityMeal ?? false },
    { name: 'ingredients', label: 'Ingredients, comma separated', value: (p.ingredients || []).join(', ') },
    { name: 'allergens', label: 'Contains (warns owners of pets with allergies)', type: 'checks', value: p.allergens || [], options: ALLERGENS.map((a) => ({ value: a, label: a })) },
    { name: 'benefits', label: 'Why it is good for dogs', type: 'textarea', value: p.benefits },
    ...NUTRITION.map(([key, label]) => ({ name: key, label, type: 'number', step: '0.1', value: p.nutrition?.[key] ?? '' })),
  ]
  const toBody = (v) => {
    const nutrition = {}
    for (const [key] of NUTRITION) {
      if (v[key] !== '' && v[key] != null) nutrition[key] = Number(v[key])
      delete v[key]
    }
    return {
      ...v,
      price: toPricePaise(v.price),
      dailyCapacity: v.dailyCapacity === '' ? null : Number(v.dailyCapacity),
      sortOrder: Number(v.sortOrder || 0),
      images: v.images,
      ingredients: String(v.ingredients || '').split(',').map((x) => x.trim()).filter(Boolean),
      nutrition: Object.keys(nutrition).length ? nutrition : null,
    }
  }
  view().innerHTML = `${pageHead('Dishes', 'What customers can order. Set a daily limit to stop orders once the kitchen is full.', `<button id="add">${icon('plus')} Add dish</button>`)}
    <div class="table-wrap stack"><table><thead><tr><th></th><th>Name</th><th>Price</th><th>Daily limit</th><th>Status</th><th></th></tr></thead><tbody>
    ${list.map((p) => `<tr><td>${p.imageUrl ? `<img src="${esc(p.imageUrl)}" alt="">${p.images?.length > 1 ? `<div class="muted photo-count">${p.images.length} photos</div>` : ''}` : ''}</td><td data-label="Dish"><b>${esc(p.name)}</b><div class="muted">${esc(p.description.slice(0, 110))}</div></td>
      <td data-label="Price">${p.sizing ? `from ${rupees(p.price)}/day<div class="muted">${p.sizing.sizes.length} sizes by dog weight</div>` : rupees(p.price)}</td><td data-label="Daily limit">${p.dailyCapacity ? `${p.dailyCapacity} a day` : '<span class="muted">No limit</span>'}</td><td data-label="Status">${pill(p.isActive)}</td>
      <td class="dish-btns"><button class="small ghost" data-edit="${p.id}">Edit</button> <button class="small ghost" data-sizes="${p.id}">${p.sizing ? 'Sizes &amp; prices' : 'Price by weight'}</button> <button class="small ghost" data-seo="${p.id}">SEO</button> <button class="small ghost" data-addons="${p.id}">Add-ons${p.addons?.length ? ` (${p.addons.reduce((n, g) => n + g.options.length, 0)})` : ''}</button> <button class="small danger" data-del="${p.id}">Remove</button></td></tr>`).join('')}
    </tbody></table></div>`
  document.getElementById('add').onclick = async () => { const v = await openForm('Add dish', fields()); if (v) save(() => api('/admin/products', { method: 'POST', body: toBody(v) })) }
  view().querySelectorAll('[data-edit]').forEach((b) => (b.onclick = async () => {
    const p = list.find((x) => x.id === b.dataset.edit)
    const v = await openForm('Edit dish', fields(p))
    if (v) save(() => api(`/admin/products/${p.id}`, { method: 'PATCH', body: toBody(v) }))
  }))
  view().querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => {
    if (confirm('Remove this dish? If it was ever ordered it is hidden instead, so order history stays.')) save(() => api(`/admin/products/${b.dataset.del}`, { method: 'DELETE' }), 'Removed')
  }))
  view().querySelectorAll('[data-sizes]').forEach((b) => (b.onclick = () => editSizing(list.find((x) => x.id === b.dataset.sizes))))
  view().querySelectorAll('[data-addons]').forEach((b) => (b.onclick = () => editAddons(list.find((x) => x.id === b.dataset.addons))))
  view().querySelectorAll('[data-seo]').forEach((b) => (b.onclick = () => editDishSeo(list.find((x) => x.id === b.dataset.seo))))
}

// ---- Add-ons per dish ----

/**
 * Editor for the extras customers can pick on a dish ("Extra chicken", "Extra vegetables"), in
 * groups. A group can be required and allow one or several picks. Each option has a price per
 * portion (per meal for a dish priced by dog weight, where it can differ per size) and the grams of
 * an ingredient it adds, which the kitchen sheet shows and stock takes off.
 */
function editAddons(p) {
  const sized = p.sizing?.sizes?.length ? [...p.sizing.sizes].sort((a, b) => a.maxWeightKg - b.maxWeightKg) : null
  const per = sized ? 'meal' : 'portion'
  const groups = p.addons?.length ? p.addons : []
  const dialog = $('#dialog')
  const form = $('#dialog-form')
  dialog.classList.add('wide')
  const sizeTable = (o = {}) => !sized ? '' : `<details class="addon-sizes" ${o.sizes ? 'open' : ''}><summary>Price and grams by dog size <span class="muted">(empty = same as above)</span></summary>
      <div class="addon-size-grid">${sized.map((z) => `<div class="addon-size" data-size="${esc(z.id)}"><span><b>${esc(z.name)}</b> <span class="muted">up to ${z.maxWeightKg} kg</span></span>
        <label>₹/meal<input name="s-price" type="number" step="1" min="0" value="${o.sizes?.[z.id] ? priceInput(o.sizes[z.id].price) : ''}" inputmode="decimal"></label>
        <label>g/meal<input name="s-grams" type="number" step="0.1" min="0" value="${o.sizes?.[z.id]?.grams ?? ''}" inputmode="decimal"></label></div>`).join('')}</div>
      <button type="button" class="small ghost" data-scale>Fill by size from the price and grams above</button>
      <span class="muted">Scales with each size's base meal (${esc(sized[0].name)} = as above).</span></details>`
  const optionRow = (o = { isActive: true }) => `<div class="addon-option" data-id="${esc(o.id || '')}">
      <div class="addon-fields">
        <label>Add-on<input name="o-name" value="${esc(o.name)}" placeholder="Extra chicken" required></label>
        <label>₹ per ${per}<input name="o-price" type="number" step="1" min="0" value="${priceInput(o.price)}" inputmode="decimal" required></label>
        <label>Grams per ${per}<input name="o-grams" type="number" step="0.1" min="0" value="${o.grams ?? ''}" inputmode="decimal" placeholder="Optional"></label>
        <label>Kitchen ingredient<input name="o-ingredient" value="${esc(o.ingredient || '')}" placeholder="${esc(o.name || 'Same as the name')}"></label>
        <label class="check"><input type="checkbox" name="o-active" ${o.isActive !== false ? 'checked' : ''}> <span>On sale</span></label>
        <button type="button" class="icon-btn" data-drop-option aria-label="Delete add-on">${icon('x')}</button>
      </div>${sizeTable(o)}
    </div>`
  const groupCard = (g = { required: false, multiple: true, options: [{ isActive: true }] }) => `<div class="addon-group" data-id="${esc(g.id || '')}">
      <div class="addon-group-head">
        <label>Group name<input name="g-name" value="${esc(g.name)}" placeholder="Extras" required></label>
        <label class="check"><input type="checkbox" name="g-required" ${g.required ? 'checked' : ''}> <span>Must pick one</span></label>
        <label class="check"><input type="checkbox" name="g-multiple" ${g.multiple !== false ? 'checked' : ''}> <span>Can pick more than one</span></label>
        <button type="button" class="small ghost" data-drop-group>Delete group</button>
      </div>
      <div class="addon-options">${g.options.map(optionRow).join('')}</div>
      <button type="button" class="small ghost" data-add-option>${icon('plus')} Add option</button>
    </div>`
  form.innerHTML = `<div class="dialog-head"><h3>${esc(p.name)}: add-ons</h3><button value="cancel" class="icon-btn" formnovalidate aria-label="Close">${icon('x')}</button></div>
    <div class="dialog-body">
      <p class="muted">Extras customers can pick on this dish, like extra chicken or extra vegetables. The price is added to each ${per}${sized ? ' (so twice a day at 2 meals a day)' : ''}. Grams and the kitchen ingredient show on the kitchen sheet and come off stock (name the ingredient as it is in Stock). Untick "On sale" to pause an add-on without deleting it.</p>
      <div id="addon-groups">${groups.map(groupCard).join('') || '<p class="muted" id="no-groups">No add-ons yet. Add a group, for example "Extras".</p>'}</div>
      <button type="button" class="ghost" id="add-group">${icon('plus')} Add group</button>
    </div>
    <p class="error" id="dialog-error"></p>
    <div class="dialog-actions"><button value="cancel" class="ghost" formnovalidate>Cancel</button><button value="ok">Save</button></div>`

  const read = () => $$('.addon-group', form).map((gc) => ({
    ...(gc.dataset.id ? { id: gc.dataset.id } : {}),
    name: gc.querySelector('[name="g-name"]').value.trim(),
    required: gc.querySelector('[name="g-required"]').checked,
    multiple: gc.querySelector('[name="g-multiple"]').checked,
    options: $$('.addon-option', gc).map((oc) => {
      const f = (n) => oc.querySelector(`[name="${n}"]`).value
      const sizes = {}
      for (const row of $$('.addon-size', oc)) {
        const price = row.querySelector('[name="s-price"]').value
        const grams = row.querySelector('[name="s-grams"]').value
        if (price !== '') sizes[row.dataset.size] = { price: toPricePaise(price), grams: grams === '' ? null : Number(grams) }
      }
      return {
        ...(oc.dataset.id ? { id: oc.dataset.id } : {}),
        name: f('o-name').trim(),
        price: toPricePaise(f('o-price')),
        grams: f('o-grams') === '' ? null : Number(f('o-grams')),
        ingredient: f('o-ingredient').trim() || null,
        isActive: oc.querySelector('[name="o-active"]').checked,
        ...(Object.keys(sizes).length ? { sizes } : {}),
      }
    }),
  }))
  form.addEventListener('click', (e) => {
    const t = e.target.closest('button')
    if (!t) return
    if (t.matches('[data-drop-option]')) t.closest('.addon-option').replaceWith()
    else if (t.matches('[data-drop-group]')) t.closest('.addon-group').replaceWith()
    else if (t.matches('[data-add-option]')) t.closest('.addon-group').querySelector('.addon-options').insertAdjacentHTML('beforeend', optionRow())
    else if (t.matches('[data-scale]')) {
      // Each size gets the price and grams scaled by its base meal, against the smallest size.
      const oc = t.closest('.addon-option')
      const price = Number(oc.querySelector('[name="o-price"]').value || 0)
      const grams = oc.querySelector('[name="o-grams"]').value
      for (const row of $$('.addon-size', oc)) {
        const z = sized.find((x) => x.id === row.dataset.size)
        const k = z.baseGrams / sized[0].baseGrams
        row.querySelector('[name="s-price"]').value = Math.round(price * k)
        row.querySelector('[name="s-grams"]').value = grams === '' ? '' : Math.round(Number(grams) * k * 10) / 10
      }
    }
  })
  $('#add-group', form).onclick = () => {
    $('#no-groups', form)?.replaceWith()
    $('#addon-groups', form).insertAdjacentHTML('beforeend', groupCard())
  }
  form.onsubmit = async (e) => {
    if (e.submitter?.value !== 'ok') return
    e.preventDefault()
    try {
      await api(`/admin/products/${p.id}`, { method: 'PATCH', body: { addons: read() } })
      dialog.close('saved')
      toast('Add-ons saved')
      refresh()
    } catch (err) {
      $('#dialog-error', form).textContent = err.message
    }
  }
  dialog.addEventListener('close', function onClose() {
    dialog.removeEventListener('close', onClose)
    dialog.classList.remove('wide')
    form.onsubmit = null
  })
  dialog.showModal()
}


// ---- Sizes by dog weight ----

const STYLES = [['GRAVY_RICE', 'Gravy + rice'], ['GRAVY', 'Gravy only']]
/** Subscription plans for dishes priced by weight: id, name, days, discount setting. */
const TERMS = [['WEEK', 'Weekly', 7, 'weeklyDiscountPct'], ['MONTH', 'Monthly', 30, 'monthlyDiscountPct'], ['QUARTER', 'Quarterly', 84, 'quarterlyDiscountPct']]
/** Days a plan runs: a dish delivered once a week has a 4-week (28-day) month. */
const termDays = (s, id, days) => (s.weeklyDelivery && id === 'MONTH' ? 28 : days)
const SHORT = { GRAVY_RICE: 'With rice', GRAVY: 'Gravy only' }
const num = (v) => (v === '' || v == null ? null : Number(v))

/**
 * Editor for a dish priced by the dog's weight: weight bands with grams and price per meal for each
 * style, the recipe as percentages of the base grams (the kitchen sheet scales it), the delivery
 * charge, and which plans (weekly, monthly, quarterly) are on sale with their discounts. "Stop pricing by weight" turns it back into a normal dish.
 */
function editSizing(p) {
  const s = p.sizing || {
    mealsPerDay: 2, mealOptions: [1, 2], deliveryFeePerDay: 2000, trial: true, weeklyDiscountPct: 0, monthlyDiscountPct: 5, quarterlyDiscountPct: 12, offeredTerms: ['WEEK', 'MONTH'],
    sizes: [{ name: '', maxWeightKg: '', baseGrams: '', options: {} }], recipe: [{ ingredient: '', percent: '' }],
  }
  const dialog = $('#dialog')
  const form = $('#dialog-form')
  dialog.classList.add('wide')
  const sizeCard = (z = {}) => `<div class="size-card" data-id="${esc(z.id || '')}">
      <div class="size-fields">
        <label>Size name<input name="name" value="${esc(z.name)}" placeholder="The Classics" required></label>
        <label>Up to (kg)<input name="maxWeightKg" type="number" step="0.1" min="0.1" value="${esc(z.maxWeightKg)}" required inputmode="decimal"></label>
        <label>Base meal (g)<input name="baseGrams" type="number" step="0.01" min="1" value="${esc(z.baseGrams)}" required inputmode="decimal" title="Target meal weight the recipe percentages apply to"></label>
        ${STYLES.map(([k]) => `<label>${SHORT[k]}: g/meal<input name="${k}-grams" type="number" step="0.01" min="0" value="${esc(z.options?.[k]?.grams ?? '')}" inputmode="decimal"></label>
        <label>${SHORT[k]}: ₹/meal<input name="${k}-price" type="number" step="1" min="0" value="${z.options?.[k] ? priceInput(z.options[k].mealPrice) : ''}" inputmode="decimal"></label>`).join('')}
      </div>
      <div class="size-foot"><span class="muted" data-preview></span><button type="button" class="small ghost" data-remove>Remove size</button></div>
    </div>`
  const recipeRow = (r = {}) => `<div class="recipe-row">
      <input name="ingredient" value="${esc(r.ingredient)}" placeholder="Ingredient">
      <label class="pct"><input name="percent" type="number" step="0.01" min="0" value="${esc(r.percent)}" inputmode="decimal"> %</label>
      <label class="check"><input type="checkbox" name="riceOnly" ${r.onlyStyle === 'GRAVY_RICE' ? 'checked' : ''}> <span>Rice (only with rice)</span></label>
      <button type="button" class="icon-btn" data-remove aria-label="Remove ingredient">${icon('x')}</button>
    </div>`
  form.innerHTML = `<div class="dialog-head"><h3>${esc(p.name)}: sizes &amp; prices</h3><button value="cancel" class="icon-btn" formnovalidate aria-label="Close">${icon('x')}</button></div>
    <div class="dialog-body">
      <p class="muted">Customers pick their dog's size (and gravy only or gravy + rice, where you offer both). They can order one trial day, then subscribe to the plans you switch on below, delivered every day (or once a week, see below). Leave a style's grams and price empty if a size isn't offered that way.</p>
      <div class="size-grid">
        <label>Usual meals a day<input name="mealsPerDay" type="number" min="1" max="4" value="${s.mealsPerDay}" required title="Picked first for customers"></label>
        <label>Delivery charge (₹)<input name="deliveryFeePerDay" type="number" step="1" min="0" value="${priceInput(s.deliveryFeePerDay)}" required inputmode="decimal" title="Per delivery: every day, or each weekly delivery when delivered once a week"></label>
      </div>
      <label class="check"><input type="checkbox" name="weeklyDelivery" ${s.weeklyDelivery ? 'checked' : ''}> <span>Delivered once a week (frozen)</span></label>
      <p class="muted">Ticked: plans bring a week of meals in one delivery, on the start day's weekday; the delivery charge is per weekly delivery and the monthly plan is 4 weeks (28 days).</p>
      <div class="offer-styles"><b>Meals a day customers can choose:</b>
        ${[1, 2, 3, 4].map((n) => `<label class="check"><input type="checkbox" name="meals-${n}" ${(s.mealOptions || [s.mealsPerDay]).includes(n) ? 'checked' : ''}> <span>${n} meal${n === 1 ? '' : 's'}</span></label>`).join('')}
        <span class="muted">The usual number is always offered. Customers see prices with delivery included.</span></div>
      <div class="plan-terms"><b>Plans customers can subscribe to</b>
        ${TERMS.map(([id, label, days, key]) => `<div class="plan-term">
          <label class="check"><input type="checkbox" name="term-${id}" ${(s.offeredTerms || ['WEEK', 'MONTH']).includes(id) ? 'checked' : ''}> <span>${label} <span class="muted">(${termDays(s, id, days)} days)</span></span></label>
          <label class="pct">Discount on food <input name="${key}" type="number" step="0.1" min="0" max="90" value="${s[key] ?? 0}" inputmode="decimal"> %</label>
        </div>`).join('')}
        <span class="muted">Untick a plan to stop selling it. The discount is kept, and plans already bought are not changed. Delivery is never discounted.</span></div>
      <label class="check"><input type="checkbox" name="trial" ${s.trial ? 'checked' : ''}> <span>Allow one trial day per customer</span></label>
      <div class="offer-styles"><b>Customers can choose:</b>
        ${STYLES.map(([k, label]) => `<label class="check"><input type="checkbox" name="offer-${k}" ${!s.offeredStyles || s.offeredStyles.includes(k) ? 'checked' : ''}> <span>${label}</span></label>`).join('')}
        <span class="muted">Untick a style to stop selling it. Its prices stay saved here, and orders already placed keep it.</span></div>
      <div class="section-title"><h2>Sizes</h2><button type="button" class="small ghost" id="add-size">${icon('plus')} Add size</button></div>
      <div id="sizes">${s.sizes.map(sizeCard).join('')}</div>
      <div class="section-title"><h2>Recipe</h2><button type="button" class="small ghost" id="add-ing">${icon('plus')} Add ingredient</button></div>
      <p class="muted">Raw weight as a % of each size's base meal. The kitchen sheet multiplies these by the meals ordered and shows the gravy recipe and the rice recipe apart. Tick "Rice" for the rice lines. <b id="recipe-total"></b></p>
      <div id="recipe">${(s.recipe.length ? s.recipe : [{}]).map(recipeRow).join('')}</div>
      <label class="water-row">Water for the gravy <input name="waterMlPerKg" type="number" step="1" min="0" max="2000" value="${s.waterMlPerKg ?? 0}" inputmode="numeric"> ml per kg of raw gravy mix</label>
      <p class="muted">The kitchen sheet adds this much water to each bag's gravy (rice not counted). 0 = no water line.</p>
      <label class="water-row">Rice: cooked from 1 kg raw <input name="riceCookedYield" type="number" step="0.01" min="0" max="10" value="${s.riceCookedYield ?? 0}" inputmode="decimal"> kg</label>
      <label class="water-row">Water for the rice <input name="riceWaterMlPerKg" type="number" step="10" min="0" max="10000" value="${s.riceWaterMlPerKg ?? 0}" inputmode="numeric"> ml per kg of raw rice</label>
      <p class="muted">The recipe has rice as cooked weight. With these set, the kitchen sheet shows raw rice (cooked ÷ yield) and the water to cook it in (1:2.3 = 2300 ml per kg). Yield 0 = cooked rice only.</p>
    </div>
    <p class="error" id="dialog-error"></p>
    <div class="dialog-actions">${p.sizing ? '<button type="button" class="danger danger-text" id="unsize">Stop pricing by weight</button>' : ''}<button value="cancel" class="ghost" formnovalidate>Cancel</button><button value="ok">Save</button></div>`

  const read = () => {
    const v = (name) => form.querySelector(`[name="${name}"]`).value
    const settings = {
      mealsPerDay: Number(v('mealsPerDay')),
      mealOptions: [1, 2, 3, 4].filter((n) => form.querySelector(`[name="meals-${n}"]`).checked || n === Number(v('mealsPerDay'))),
      deliveryFeePerDay: toPricePaise(v('deliveryFeePerDay')),
      weeklyDelivery: form.querySelector('[name="weeklyDelivery"]').checked,
      trial: form.querySelector('[name="trial"]').checked,
      weeklyDiscountPct: Number(v('weeklyDiscountPct') || 0),
      monthlyDiscountPct: Number(v('monthlyDiscountPct') || 0),
      quarterlyDiscountPct: Number(v('quarterlyDiscountPct') || 0),
      offeredTerms: TERMS.map(([id]) => id).filter((id) => form.querySelector(`[name="term-${id}"]`).checked),
      offeredStyles: STYLES.map(([k]) => k).filter((k) => form.querySelector(`[name="offer-${k}"]`).checked),
      waterMlPerKg: Number(v('waterMlPerKg') || 0),
      riceCookedYield: Number(v('riceCookedYield') || 0),
      riceWaterMlPerKg: Number(v('riceWaterMlPerKg') || 0),
    }
    const sizes = $$('.size-card', form).map((card) => {
      const f = (n) => card.querySelector(`[name="${n}"]`).value
      const options = {}
      for (const [k] of STYLES) {
        if (f(`${k}-grams`) !== '' && f(`${k}-price`) !== '') options[k] = { grams: Number(f(`${k}-grams`)), mealPrice: toPricePaise(f(`${k}-price`)) }
      }
      return { ...(card.dataset.id ? { id: card.dataset.id } : {}), name: f('name').trim(), maxWeightKg: num(f('maxWeightKg')), baseGrams: num(f('baseGrams')), options }
    })
    const recipe = $$('.recipe-row', form)
      .map((row) => ({
        ingredient: row.querySelector('[name="ingredient"]').value.trim(),
        percent: Number(row.querySelector('[name="percent"]').value || 0),
        ...(row.querySelector('[name="riceOnly"]').checked ? { onlyStyle: 'GRAVY_RICE' } : {}),
      }))
      .filter((r) => r.ingredient)
    return { ...settings, sizes, recipe }
  }
  // Live price check under each size: one day and a month, as customers will see them.
  const preview = () => {
    let sz
    try { sz = read() } catch { return }
    $$('.size-card', form).forEach((card, i) => {
      const z = sz.sizes[i]
      card.querySelector('[data-preview]').textContent = STYLES.filter(([k]) => z.options[k] && sz.offeredStyles.includes(k)).flatMap(([k, label]) => sz.mealOptions.map((meals) => {
        const day = z.options[k].mealPrice * meals
        const plans = TERMS.filter(([id]) => sz.offeredTerms.includes(id))
          .map(([id, tl, d, key]) => {
            const days = termDays(sz, id, d)
            const deliveries = sz.weeklyDelivery ? Math.ceil(days / 7) : days
            return `${rupees(day * days - Math.round((day * days * sz[key]) / 10000) * 100 + sz.deliveryFeePerDay * deliveries)} ${tl.toLowerCase()}`
          })
        return `${label}, ${meals} meal${meals === 1 ? '' : 's'}: ${rupees(day + Math.round(sz.deliveryFeePerDay / (sz.weeklyDelivery ? 700 : 100)) * 100)}/day incl. delivery${plans.length ? ` · ${plans.join(' · ')}` : ''}`
      })).join(' · ') || 'Add grams and a price for at least one style'
    })
    const sum = (rows) => Math.round(rows.reduce((n, r) => n + r.percent, 0) * 100) / 100
    const gravy = sum(sz.recipe.filter((r) => r.onlyStyle !== 'GRAVY_RICE'))
    const rice = sum(sz.recipe.filter((r) => r.onlyStyle === 'GRAVY_RICE'))
    $('#recipe-total', form).textContent = `Gravy ${gravy}% raw${sz.waterMlPerKg ? ` + ${Math.round(gravy * sz.waterMlPerKg) / 1000}% water` : ''}, rice ${rice}%.`
  }
  form.addEventListener('input', preview)
  form.addEventListener('click', (e) => {
    const rm = e.target.closest('[data-remove]')
    if (rm) { rm.closest('.size-card, .recipe-row').remove(); preview() }
  })
  $('#add-size', form).onclick = () => { $('#sizes', form).insertAdjacentHTML('beforeend', sizeCard()); preview() }
  $('#add-ing', form).onclick = () => { $('#recipe', form).insertAdjacentHTML('beforeend', recipeRow()); preview() }
  const unsize = $('#unsize', form)
  if (unsize) unsize.onclick = () => {
    if (!confirm(`Stop pricing ${p.name} by weight? It goes back to one price (${rupees(p.price)}). Orders and subscriptions already placed keep their sizes.`)) return
    dialog.close('cancel')
    save(() => api(`/admin/products/${p.id}`, { method: 'PATCH', body: { sizing: null } }))
  }
  // Save without closing, so a mistake can be fixed without retyping the table.
  form.onsubmit = async (e) => {
    if (e.submitter?.value !== 'ok') return
    e.preventDefault()
    try {
      await api(`/admin/products/${p.id}`, { method: 'PATCH', body: { sizing: read() } })
      dialog.close('saved')
      toast('Sizes saved')
      refresh()
    } catch (err) {
      $('#dialog-error', form).textContent = err.message
    }
  }
  dialog.addEventListener('close', function onClose() {
    dialog.removeEventListener('close', onClose)
    dialog.classList.remove('wide')
    form.onsubmit = null
  })
  preview()
  dialog.showModal()
}

// ---- Meal plans ----

export async function plans() {
  const [list, dishes] = await Promise.all([api('/admin/meal-plans'), api('/admin/products')])
  const fields = (m = {}) => [
    { name: 'name', label: 'Name', value: m.name, required: true },
    { name: 'description', label: 'Description', type: 'textarea', value: m.description },
    { name: 'price', label: 'Price per month (₹)', type: 'number', step: '1', min: 0, value: priceInput(m.price), required: true },
    { name: 'imageUrl', label: 'Image link', type: 'image', value: m.imageUrl },
    { name: 'dishIds', label: 'Dishes in this plan', type: 'checks', value: (m.dishes || []).map((d) => d.dishId), options: dishes.map((p) => ({ value: p.id, label: p.name })) },
    { name: 'sortOrder', label: 'Display order', type: 'number', value: m.sortOrder ?? 0 },
    { name: 'isActive', label: 'Show on the website', type: 'checkbox', value: m.isActive ?? true },
  ]
  const toBody = (v) => ({ ...v, price: toPricePaise(v.price), sortOrder: Number(v.sortOrder || 0), imageUrl: v.imageUrl || null })
  view().innerHTML = `${pageHead('Meal plans', 'Monthly subscriptions customers can sign up for.', `<button id="add">${icon('plus')} Add meal plan</button>`)}
    <div class="table-wrap stack"><table><thead><tr><th></th><th>Name</th><th>Includes</th><th>Price</th><th>Status</th><th></th></tr></thead><tbody>
    ${list.map((m) => `<tr><td>${m.imageUrl ? `<img src="${esc(m.imageUrl)}" alt="">` : ''}</td><td data-label="Plan"><b>${esc(m.name)}</b></td>
      <td data-label="Includes" class="muted">${m.dishes.map((d) => esc(d.name)).join('<br>')}</td><td data-label="Price">${rupees(m.price)} / month</td><td data-label="Status">${pill(m.isActive)}</td>
      <td style="white-space:nowrap"><button class="small ghost" data-edit="${m.id}">Edit</button> <button class="small danger" data-del="${m.id}">Remove</button></td></tr>`).join('')}
    </tbody></table></div>`
  document.getElementById('add').onclick = async () => { const v = await openForm('Add meal plan', fields()); if (v) save(() => api('/admin/meal-plans', { method: 'POST', body: toBody(v) })) }
  view().querySelectorAll('[data-edit]').forEach((b) => (b.onclick = async () => {
    const m = list.find((x) => x.id === b.dataset.edit)
    const v = await openForm('Edit meal plan', fields(m))
    if (v) save(() => api(`/admin/meal-plans/${m.id}`, { method: 'PATCH', body: toBody(v) }))
  }))
  view().querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => {
    if (confirm('Remove this meal plan? If anyone subscribed it is hidden instead.')) save(() => api(`/admin/meal-plans/${b.dataset.del}`, { method: 'DELETE' }), 'Removed')
  }))
}

// ---- Delivery areas ----

const areaFilter = { q: '', zone: '', status: '' }

export async function pincodes() {
  const f = areaFilter
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString()
  const [list, all] = await Promise.all([api(`/admin/pincodes${qs ? '?' + qs : ''}`), qs ? api('/admin/pincodes') : null])
  const zones = [...new Set((all ?? list).map((p) => p.zone))].sort()
  const fields = (p = {}) => [
    { name: 'pincode', label: 'Pincode (6 digits)', value: p.pincode, required: true, pattern: '[1-9][0-9]{5}', inputmode: 'numeric' },
    { name: 'areaName', label: 'Area name (shown to customers)', value: p.areaName, required: true, help: 'e.g. Sahakar Nagar & Amruthahalli' },
    { name: 'localities', label: 'Localities covered', type: 'textarea', value: (p.localities || []).join(', '), help: 'Separate with commas' },
    { name: 'zone', label: 'Zone', value: p.zone, required: true, list: zones, help: 'Pick an existing zone or type a new one. The delivery run groups stops by zone.' },
    { name: 'latitude', label: 'Latitude (map centre)', type: 'number', step: 'any', value: p.latitude ?? '', help: 'Right-click the spot in Google Maps to copy its coordinates' },
    { name: 'longitude', label: 'Longitude (map centre)', type: 'number', step: 'any', value: p.longitude ?? '' },
    { name: 'isActive', label: 'We deliver here now', type: 'checkbox', value: p.isActive ?? true },
  ]
  const num = (v) => (v === '' || v == null ? null : Number(v))
  const toBody = (v) => ({ ...v, latitude: num(v.latitude), longitude: num(v.longitude) })
  const activeCount = (all ?? list).filter((p) => p.isActive).length
  view().innerHTML = `${pageHead('Delivery areas', `${activeCount} active of ${(all ?? list).length} pincodes. Orders are only accepted for active ones.`, `<button id="add">${icon('plus')} Add pincode</button>`)}
    <div class="toolbar">
      <input id="f-q" aria-label="Search delivery areas" type="search" placeholder="Search pincode, area or locality" value="${esc(f.q)}">
      <select id="f-zone" aria-label="Zone"><option value="">All zones</option>${zones.map((z) => `<option ${z === f.zone ? 'selected' : ''}>${esc(z)}</option>`).join('')}</select>
      <select id="f-status" aria-label="Status">${[['', 'Any status'], ['active', 'Active'], ['inactive', 'Paused']].map(([v, l]) => `<option value="${v}" ${v === f.status ? 'selected' : ''}>${l}</option>`).join('')}</select>
    </div>
    <div class="table-wrap stack"><table><thead><tr><th>Pincode</th><th>Area</th><th>Zone</th><th>Status</th><th></th></tr></thead><tbody>
    ${list.map((p) => `<tr><td data-label="Pincode"><b>${esc(p.pincode)}</b>${p.latitude == null ? '<div class="muted">No map point</div>' : ''}</td>
      <td data-label="Area">${esc(p.areaName)}<div class="muted">${esc(p.localities.join(', '))}</div></td>
      <td data-label="Zone" class="muted">${esc(p.zone)}</td><td data-label="Status">${pill(p.isActive, 'Active', 'Paused')}</td>
      <td style="white-space:nowrap"><button class="small ghost" data-toggle="${p.id}">${p.isActive ? 'Pause' : 'Resume'}</button>
        <button class="small ghost" data-edit="${p.id}">Edit</button> <button class="small danger" data-del="${p.id}">Delete</button></td></tr>`).join('') || '<tr><td colspan="5" class="muted">No pincodes match.</td></tr>'}
    </tbody></table></div>`
  const apply = () => { Object.assign(f, { q: document.getElementById('f-q').value.trim(), zone: document.getElementById('f-zone').value, status: document.getElementById('f-status').value }); refresh() }
  document.getElementById('f-zone').onchange = apply
  document.getElementById('f-status').onchange = apply
  document.getElementById('f-q').onkeydown = (e) => { if (e.key === 'Enter') apply() }
  document.getElementById('add').onclick = async () => { const v = await openForm('Add pincode', fields()); if (v) save(() => api('/admin/pincodes', { method: 'POST', body: toBody(v) }), 'Pincode added') }
  view().querySelectorAll('[data-toggle]').forEach((b) => (b.onclick = () => {
    const p = list.find((x) => x.id === b.dataset.toggle)
    save(() => api(`/admin/pincodes/${p.id}`, { method: 'PATCH', body: { isActive: !p.isActive } }), p.isActive ? `Paused ${p.pincode}` : `Resumed ${p.pincode}`)
  }))
  view().querySelectorAll('[data-edit]').forEach((b) => (b.onclick = async () => {
    const p = list.find((x) => x.id === b.dataset.edit)
    const v = await openForm(`Edit ${p.pincode}`, fields(p))
    if (v) save(() => api(`/admin/pincodes/${p.id}`, { method: 'PATCH', body: toBody(v) }))
  }))
  view().querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => {
    const p = list.find((x) => x.id === b.dataset.del)
    if (confirm(`Delete ${p.pincode} (${p.areaName})? Customers there won't be able to order. To stop deliveries for a while, use Pause instead.`)) {
      save(() => api(`/admin/pincodes/${p.id}`, { method: 'DELETE' }), 'Deleted')
    }
  }))
}

// ---- Kindness campaigns ----

export async function campaigns() {
  const [list, meal] = await Promise.all([api('/admin/campaigns'), api('/admin/community-meal')])
  const fields = (c = {}) => [
    { name: 'name', label: 'Name', value: c.name, required: true },
    { name: 'description', label: 'Description', type: 'textarea', value: c.description },
    { name: 'costAmount', label: 'Contribution per order (₹)', type: 'number', step: '1', min: 0, value: priceInput(c.costAmount), required: true },
    { name: 'imageUrl', label: 'Image link', type: 'image', value: c.imageUrl },
    { name: 'isActive', label: 'Show at checkout', type: 'checkbox', value: c.isActive ?? true },
  ]
  const toBody = (v) => ({ ...v, costAmount: toPricePaise(v.costAmount), imageUrl: v.imageUrl || null })
  view().innerHTML = `${pageHead('Kindness', 'What customers can add at checkout to feed community dogs.', `<button id="add">${icon('plus')} Add campaign</button>`)}
    <div class="card community-card"><div class="card-head"><h2>${icon('heart')} Feed a community dog</h2>${pill(meal.enabled, 'Shown at checkout', 'Paused')}</div>
      <p class="muted" style="margin:6px 0 0">Customers add as many meals as they like to their order, at ${rupees(meal.price)} a meal. Paid meals count on their kindness meter and as dogs fed.</p>
      <p class="muted" style="margin:6px 0 0">Monthly goal on the Kindness page: <b>${Number(meal.monthlyGoal || 5000).toLocaleString('en-IN')} streetie meals</b>.</p>
      <div class="actions"><button class="small ghost" id="meal-edit">Change price, goal or pause</button></div></div>
    <div class="section-title"><h2>Campaigns</h2></div>
    <div class="list">${list.map((c) => `<div class="item"><div class="item-top"><div><h3>${esc(c.name)} ${pill(c.isActive)}</h3><span class="item-sub">${esc(c.description)}</span></div>
      <div style="text-align:right"><div class="amount">${rupees(c.summary.totalRaised)}</div><span class="muted">${c.summary.successfulContributionCount} paid contributions</span></div></div>
      <span class="item-sub">${rupees(c.costAmount)} per order</span>
      <div class="item-actions"><button class="small ghost" data-edit="${c.id}">Edit</button></div></div>`).join('') || empty('No campaigns yet.', 'heart')}</div>`
  document.getElementById('add').onclick = async () => { const v = await openForm('Add campaign', fields()); if (v) save(() => api('/admin/campaigns', { method: 'POST', body: toBody(v) })) }
  document.getElementById('meal-edit').onclick = async () => {
    const v = await openForm('Feed a community dog', [
      { name: 'price', label: 'Price of one meal (₹)', type: 'number', step: '1', min: 1, value: priceInput(meal.price), required: true, inputmode: 'decimal' },
      { name: 'monthlyGoal', label: 'Monthly goal (streetie meals)', type: 'number', step: '1', min: 1, value: meal.monthlyGoal || 5000, required: true, inputmode: 'numeric' },
      { name: 'enabled', label: 'Show at checkout', type: 'checkbox', value: meal.enabled },
    ])
    if (v) save(() => api('/admin/community-meal', { method: 'PUT', body: { price: toPricePaise(v.price), monthlyGoal: Math.round(Number(v.monthlyGoal)), enabled: v.enabled } }))
  }
  view().querySelectorAll('[data-edit]').forEach((b) => (b.onclick = async () => {
    const c = list.find((x) => x.id === b.dataset.edit)
    const v = await openForm('Edit campaign', fields(c))
    if (v) save(() => api(`/admin/campaigns/${c.id}`, { method: 'PATCH', body: toBody(v) }))
  }))
}

// ---- Announcements ----

export async function announce() {
  view().innerHTML = `${pageHead('Announce', "Sends a message to every customer's notifications in the app.")}
    <form class="card" id="nf" style="display:grid;gap:12px;max-width:620px">
      <label>Title <input name="title" required maxlength="120" placeholder="e.g. New dish: Fish & Pumpkin Bowl"></label>
      <label>Message <textarea name="body" required maxlength="1000"></textarea></label>
      <button class="primary">${icon('bell')} Send to all customers</button></form>`
  document.getElementById('nf').onsubmit = async (e) => {
    e.preventDefault()
    const f = new FormData(e.target)
    if (!confirm('Send this to every customer?')) return
    try {
      const r = await api('/admin/notifications', { method: 'POST', body: { title: f.get('title'), body: f.get('body') } })
      toast(`Sent to ${r.sent} customers`)
      e.target.reset()
    } catch (err) { toast(err.message) }
  }
}

// ---- CSV export ----

export async function exportCsv() {
  const t = todayIST()
  view().innerHTML = `${pageHead('Export CSV', 'Spreadsheets for your accounts. They open in Excel or Google Sheets.')}
    <form class="card" id="ex" style="display:grid;gap:12px;max-width:620px">
      <div class="grid-2"><label>From <input type="date" name="from" value="${addDays(t, -30)}"></label><label>To <input type="date" name="to" value="${t}"></label></div>
      <p class="muted" style="margin:0">Orders are picked by delivery date; payments by the day the money came in.</p>
      <div class="actions">
        <button type="button" data-file="orders">${icon('download')} Orders</button>
        <button type="button" data-file="payments">${icon('download')} Payments</button>
        <button type="button" class="ghost" data-file="customers">${icon('download')} All customers</button>
      </div></form>`
  view().querySelectorAll('[data-file]').forEach((b) => (b.onclick = () => {
    const f = new FormData(document.getElementById('ex'))
    const qs = new URLSearchParams({ from: f.get('from'), to: f.get('to') })
    download(`/admin/export/${b.dataset.file}.csv${b.dataset.file === 'customers' ? '' : '?' + qs}`, `${b.dataset.file}.csv`)
      .then(() => toast('Downloaded'))
      .catch((e) => toast(e.message))
  }))
}
