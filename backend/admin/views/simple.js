// Simple staff screens: big text, pictures, one clear button per job.
// Staff logins always get these for Kitchen, Deliveries, Production and Packing; the owner can peek with "Staff view".
import { $, addDays, addressText, api, bindSharePdf, esc, fmtDay, fmtTime, isOwner, mapsLink, phoneDigits, refresh, rupees, telLink, toast, todayIST, view } from '../lib.js'

const PREVIEW_KEY = 'nnt_staff_view'
/** Staff always; the owner only while previewing the staff view. */
export const simpleOn = () => {
  if (!isOwner()) return true
  try { return localStorage.getItem(PREVIEW_KEY) === '1' } catch { return false }
}
/** The owner's switch between the full page and what staff see. */
export const viewSwitch = () =>
  isOwner() ? `<button class="ghost s-switch" id="view-switch">${simpleOn() ? '↩ Full view' : '👀 Staff view'}</button>` : ''
export function bindViewSwitch() {
  const b = document.getElementById('view-switch')
  if (!b) return
  b.onclick = () => {
    try { localStorage.setItem(PREVIEW_KEY, simpleOn() ? '0' : '1') } catch {}
    refresh()
  }
}

// ---- Shared bits ----

const kgText = (n) => `${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 1 })}`
const gramsText = (g, unit) => {
  if (unit === 'ml') return g >= 1000 ? `${kgText(g / 1000)} L` : `${Math.round(g)} ml`
  return g >= 1000 ? `${kgText(g / 1000)} kg` : `${Math.round(g)} g`
}

/** A picture for an ingredient, so the name doesn't have to be read. */
export function foodEmoji(name) {
  const n = String(name).toLowerCase()
  const pick = [
    [/water/, '💧'], [/chicken|meat|mutton/, '🍗'], [/egg/, '🥚'], [/fish/, '🐟'], [/rice/, '🍚'], [/pumpkin/, '🎃'],
    [/carrot/, '🥕'], [/spinach|greens|palak|leaf|beans/, '🥬'], [/potato/, '🥔'], [/sweet potato/, '🍠'], [/oil|ghee/, '🫗'],
    [/turmeric|haldi|salt|spice|powder|calcium|supplement/, '🧂'], [/curd|milk|paneer/, '🥛'], [/ragi|oats|millet|dal|lentil/, '🌾'], [/veg/, '🥦'],
  ]
  return pick.find(([re]) => re.test(n))?.[1] ?? '🥄'
}

/** Ticks kept on this phone only (what's weighed, which bag is packed, which pot is done). */
function ticks(scope, date) {
  const key = `nnt_tick_${scope}_${date}`
  let set
  try { set = new Set(JSON.parse(localStorage.getItem(key) || '[]')) } catch { set = new Set() }
  return {
    has: (id) => set.has(String(id)),
    toggle(id) {
      id = String(id)
      set.has(id) ? set.delete(id) : set.add(id)
      try { localStorage.setItem(key, JSON.stringify([...set])) } catch {}
    },
  }
}

const head = (emoji, title, sub = '') => `<div class="s-head"><span class="s-head-emoji" aria-hidden="true">${emoji}</span>
  <div><h1>${esc(title)}</h1>${sub ? `<p>${esc(sub)}</p>` : ''}</div>${viewSwitch()}</div>`

/** Two big day buttons instead of a calendar. Another date (owner picked it) shows as a third, selected button. */
function dayButtons(value, first) {
  const t = todayIST()
  const days = first === 'tomorrow' ? [[addDays(t, 1), 'Tomorrow'], [t, 'Today']] : [[t, 'Today'], [addDays(t, 1), 'Tomorrow']]
  if (!days.some(([d]) => d === value)) days.push([value, fmtDay(value)])
  return `<div class="s-days">${days.map(([d, label]) => `<button type="button" class="${d === value ? 'on' : ''}" data-day="${d}"><b>${esc(label)}</b><span>${esc(fmtDay(d))}</span></button>`).join('')}</div>`
}
function bindDays(onChange) {
  view().querySelectorAll('[data-day]').forEach((b) => (b.onclick = () => onChange(b.dataset.day)))
}

const progress = (done, total, what) => {
  const pct = total ? Math.round((done / total) * 100) : 0
  return `<div class="s-progress ${total && done === total ? 'all' : ''}"><div class="s-progress-text"><b>${done} / ${total}</b><span>${esc(what)}</span>${total && done === total ? '<span class="s-yay">✅ All done!</span>' : ''}</div>
    <div class="s-bar"><div style="width:${pct}%"></div></div></div>`
}

const step = (n, emoji, title, note = '') => `<div class="s-step"><span class="s-step-no">${n}</span><h2>${emoji} ${esc(title)}</h2>${note ? `<span class="s-step-note">${esc(note)}</span>` : ''}</div>`
const emptyBig = (emoji, text) => `<div class="s-empty"><span aria-hidden="true">${emoji}</span><p>${esc(text)}</p></div>`

const mapBtn = (url) => (url ? `<a class="s-btn map" href="${esc(url)}" target="_blank" rel="noopener"><span aria-hidden="true">🧭</span>Map</a>` : '')
const callBtn = (phone) => (phoneDigits(phone) ? `<a class="s-btn call" href="${telLink(phone)}"><span aria-hidden="true">📞</span>Call</a>` : '')

/**
 * A big question with picture buttons, instead of a small browser pop-up. Resolves with the chosen value, or null.
 * choices: [{ value, emoji, label, tone: 'ok' | 'bad' | 'plain' }]
 */
export function bigAsk({ emoji = '❓', title, text = '', choices }) {
  let d = $('#s-ask')
  if (!d) {
    d = document.createElement('dialog')
    d.id = 's-ask'
    d.className = 's-ask'
    document.body.append(d)
  }
  d.innerHTML = `<div class="s-ask-emoji" aria-hidden="true">${emoji}</div><h2>${title}</h2>${text ? `<p>${text}</p>` : ''}
    <div class="s-ask-btns">${choices.map((c, i) => `<button type="button" class="${c.tone || 'plain'}" data-i="${i}"><span aria-hidden="true">${c.emoji || ''}</span>${esc(c.label)}</button>`).join('')}</div>`
  d.showModal()
  return new Promise((resolve) => {
    let picked = null
    d.querySelectorAll('[data-i]').forEach((b) => (b.onclick = () => { picked = choices[Number(b.dataset.i)].value; d.close() }))
    d.addEventListener('close', () => resolve(picked), { once: true })
  })
}

/** Saves, then shows a big green tick for a moment before the page refreshes. */
async function doSave(fn, msg) {
  try {
    await fn()
    flash(msg)
    refresh()
  } catch (err) {
    toast(err.message)
  }
}
function flash(msg) {
  const f = document.createElement('div')
  f.className = 's-flash'
  f.innerHTML = `<span aria-hidden="true">✅</span><b>${esc(msg)}</b>`
  document.body.append(f)
  setTimeout(() => f.remove(), 1400)
}

/** "Did you get the money?" for a delivery with money due. Returns the body to send, or null if they backed out. */
async function deliveredWithMoney(due, total) {
  const pick = await bigAsk({
    emoji: '💰',
    title: `Did you get <span class="s-money">${esc(rupees(due))}</span>?`,
    choices: [
      { value: 'CASH', emoji: '💵', label: 'Yes, cash', tone: 'ok' },
      { value: 'UPI', emoji: '📱', label: 'Yes, UPI / GPay', tone: 'ok' },
      { value: 'NONE', emoji: '🚫', label: 'No money given', tone: 'bad' },
      { value: null, emoji: '↩', label: 'Go back', tone: 'plain' },
    ],
  })
  if (!pick) return null
  return pick === 'NONE' ? { status: 'DELIVERED' } : { status: 'DELIVERED', paidAmount: total, paymentMethod: pick }
}

// ---- Shop kitchen ----

/** k: /admin/kitchen. setDate(d) loads another day. */
export function kitchenSimple(k, setDate, pdf) {
  const tk = ticks('kitchen', k.date)
  const nothing = !k.dishes.length && !k.plans.length && !k.packing.length && !k.sized?.length
  const parts = (k.ingredientParts?.length ? k.ingredientParts : k.ingredients?.length ? [{ label: 'Recipe', lines: k.ingredients }] : [])
  const weighLines = [
    ...parts.flatMap((g, gi) => g.lines.filter((l) => !l.makes).map((l, li) => ({ id: `w${gi}.${li}`, group: g.label, name: l.name, amount: gramsText(l.grams, l.unit) }))),
    ...(k.addonIngredients ?? []).map((l, i) => ({ id: `a${i}`, group: 'Extra (add-ons)', name: l.name, amount: gramsText(l.grams) })),
  ]
  const makes = parts.flatMap((g) => g.lines.filter((l) => l.makes))
  const bags = k.packing.map((p, i) => ({ ...p, id: `b${i}`, batch: k.batches?.find((b) => b.customer === p.customer && (b.kind === 'subscription') === (p.kind === 'subscription')) }))
  const packed = bags.filter((b) => tk.has(b.id)).length
  let n = 0
  view().innerHTML = `${head('🍲', 'Kitchen', 'Cook, weigh, pack.')}
    ${dayButtons(k.date, 'tomorrow')}
    ${k.allergies.map((a) => `<div class="s-alert"><span aria-hidden="true">⚠️</span><div><b>NO ${esc(a.allergies.join(', ').toUpperCase())}</b><span>for ${esc(a.pet)} (${esc(a.owner)})</span></div></div>`).join('')}
    ${nothing ? emptyBig('😴', 'Nothing to cook for this day.') : `
    ${k.dishes.length || k.plans.length ? `${step(++n, '🍳', 'Cook')}
      <div class="s-cook">${[...k.dishes.map((d) => [d.quantity, d.name]), ...k.plans.map((p) => [p.deliveries, p.name])].map(([q, name]) => `<div class="s-cook-row"><b>${q}</b><span>×</span><h3>${esc(name)}</h3></div>`).join('')}</div>` : ''}
    ${weighLines.length ? `${step(++n, '⚖️', 'Weigh', 'Tap when done')}
      ${[...new Set(weighLines.map((l) => l.group))].map((g) => `<h3 class="s-sub">${esc(g)}</h3><div class="s-tiles">${weighLines.filter((l) => l.group === g).map((l) => `
        <button type="button" class="s-tile ${tk.has(l.id) ? 'done' : ''}" data-tick="${l.id}"><span class="s-tile-pic" aria-hidden="true">${tk.has(l.id) ? '✅' : foodEmoji(l.name)}</span><span class="s-tile-name">${esc(l.name)}</span><b>${esc(l.amount)}</b></button>`).join('')}</div>`).join('')}
      ${makes.length ? `<p class="s-note">${makes.map((m) => `${foodEmoji(m.name)} Makes ${esc(gramsText(m.grams, m.unit))} ${esc(m.name.toLowerCase().replace(/^makes:?\s*/, ''))}`).join(' · ')}</p>` : ''}` : ''}
    ${bags.length ? `${step(++n, '🛍️', 'Pack bags')}
      ${progress(packed, bags.length, 'bags packed')}
      <div class="s-cards">${bags.map((b, i) => {
        const done = tk.has(b.id)
        const bt = b.batch
        return `<div class="s-card ${done ? 'done' : ''}">
          <div class="s-card-top"><span class="s-no">${done ? '✓' : i + 1}</span><div class="s-card-name"><h3>${esc(b.customer)}</h3>
            ${bt?.dogs?.length ? `<span>🐶 ${esc(bt.dogs.join(', '))}</span>` : ''}</div>
            ${b.kind === 'subscription' ? '<span class="s-tag plan">PLAN</span>' : bt?.trial ? '<span class="s-tag trial">TRIAL</span>' : ''}</div>
          ${done ? '' : `<ul class="s-items">${b.items.map((it) => `<li>${esc(it)}</li>`).join('')}</ul>
          ${bt ? `<div class="s-big-line"><span>🥣</span><b>${bt.meals} meals × ${bt.mealGrams} g</b></div><div class="s-small">${esc(bt.size)} · ${esc(bt.style)}</div>` : ''}
          ${bt?.addons?.length ? `<div class="s-extra">➕ ${bt.addons.map((a) => `<b>${esc(a.name)}</b>${a.total ? ` ${esc(gramsText(a.total))}` : ''}`).join(', ')}</div>` : ''}
          ${b.note ? `<div class="s-memo">📝 ${esc(b.note)}</div>` : ''}
          ${bt?.hasRecipe ? `<details class="s-recipe"><summary>See recipe for this bag</summary>${(bt.parts?.length ? bt.parts : [{ label: 'Recipe', lines: bt.ingredients }]).map((g) => `<h4>${esc(g.label)}</h4>${g.lines.map((l) => `<div class="s-recipe-row"><span>${foodEmoji(l.name)} ${esc(l.name)}</span><b>${esc(gramsText(l.total, l.unit))}</b></div>`).join('')}`).join('')}</details>` : ''}`}
          <button type="button" class="s-main ${done ? 'undo' : 'ok'}" data-tick="${b.id}">${done ? '↩ Not packed' : '✓ Packed'}</button>
        </div>`
      }).join('')}</div>` : ''}`}
    <div class="s-foot"><button class="ghost" id="share-pdf">⬇ <span>Share PDF</span></button></div>`
  bindDays(setDate)
  bindViewSwitch()
  bindSharePdf('share-pdf', ...pdf)
  view().querySelectorAll('[data-tick]').forEach((b) => (b.onclick = () => { tk.toggle(b.dataset.tick); kitchenSimple(k, setDate, pdf) }))
}

// ---- Shop deliveries ----

/** d: /admin/deliveries. */
export function deliveriesSimple(d, setDate, pdf) {
  const stops = d.groups.flatMap((g) => g.stops.map((s) => ({ ...s, zone: g.zone })))
  const left = stops.filter((s) => s.status !== 'DELIVERED')
  const done = stops.filter((s) => s.status === 'DELIVERED')
  const card = (s, i) => {
    const phone = s.customer.phone || s.address?.phone
    const started = s.status === 'IN_DELIVERY'
    return `<div class="s-card ${started ? 'going' : ''}">
      <div class="s-card-top"><span class="s-no">${i + 1}</span><div class="s-card-name"><h3>${esc(s.customer.name)}</h3><span>📍 ${esc(s.area || s.zone)}${s.pincode ? ` · ${esc(s.pincode)}` : ''}</span></div>
        ${s.kind === 'subscription' ? '<span class="s-tag plan">PLAN</span>' : ''}</div>
      <ul class="s-items">${s.items.map((it) => `<li><b>${it.quantity} ×</b> ${esc(it.name)}</li>`).join('')}</ul>
      ${s.amountDue ? `<div class="s-collect"><span aria-hidden="true">💰</span><div><small>TAKE MONEY</small><b>${esc(rupees(s.amountDue))}</b></div></div>` : '<div class="s-paid">✅ Already paid. No money.</div>'}
      <div class="s-addr">${s.address ? esc(addressText(s.address)) : '⚠️ No address. Call the customer.'}</div>
      ${s.note ? `<div class="s-memo">📝 ${esc(s.note)}</div>` : ''}
      <div class="s-btn-row">${mapBtn(mapsLink(s.address, s.area))}${callBtn(phone)}</div>
      ${started
        ? `<button type="button" class="s-main ok" data-done="${s.kind}:${s.id}">✓ Delivered</button>`
        : `<button type="button" class="s-main go" data-go="${s.kind}:${s.id}">🛵 Start going</button>`}
    </div>`
  }
  view().innerHTML = `${head('🛵', 'Deliveries')}
    ${dayButtons(d.date, 'today')}
    ${stops.length ? `${progress(done.length, stops.length, 'delivered')}
      ${d.totals.toCollect ? `<div class="s-collect total"><span aria-hidden="true">💰</span><div><small>MONEY TO TAKE TODAY</small><b>${esc(rupees(d.totals.toCollect))}</b></div></div>` : ''}
      <div class="s-cards">${left.map(card).join('')}</div>
      ${done.length ? `<h3 class="s-sub">✅ Done</h3><div class="s-done-list">${done.map((s) => `<div class="s-done-row"><span>✅ ${esc(s.customer.name)}</span><button type="button" class="s-undo" data-undo="${s.kind}:${s.id}">↩ Undo</button></div>`).join('')}</div>` : ''}`
      : emptyBig('😴', 'No deliveries this day.')}
    <div class="s-foot"><button class="ghost" id="share-pdf">⬇ <span>Share PDF</span></button></div>`
  bindDays(setDate)
  bindViewSwitch()
  bindSharePdf('share-pdf', ...pdf)
  const find = (key) => { const [kind, id] = key.split(':'); return { kind, id, s: stops.find((x) => x.id === id && x.kind === kind) } }
  const send = (kind, id, body) => (kind === 'order'
    ? api(`/admin/orders/${id}`, { method: 'PATCH', body })
    : api(`/admin/subscription-deliveries/${id}/${d.date}`, { method: 'PUT', body: { status: body.status } }))
  view().querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => {
    const { kind, id } = find(b.dataset.go)
    doSave(() => send(kind, id, { status: 'IN_DELIVERY' }), 'Customer told you are coming')
  }))
  view().querySelectorAll('[data-done]').forEach((b) => (b.onclick = async () => {
    const { kind, id, s } = find(b.dataset.done)
    let body = { status: 'DELIVERED' }
    if (kind === 'order' && s.amountDue) {
      body = await deliveredWithMoney(s.amountDue, s.totalAmount)
      if (!body) return
    } else if (!(await bigAsk({ emoji: '📦', title: `Food given to <b>${esc(s.customer.name)}</b>?`, choices: [{ value: true, emoji: '✓', label: 'Yes, given', tone: 'ok' }, { value: null, emoji: '↩', label: 'Go back' }] }))) return
    doSave(() => send(kind, id, body), 'Delivered')
  }))
  view().querySelectorAll('[data-undo]').forEach((b) => (b.onclick = async () => {
    const { kind, id, s } = find(b.dataset.undo)
    if (!(await bigAsk({ emoji: '↩', title: `Undo <b>${esc(s.customer.name)}</b>?`, text: 'Only if it was NOT delivered.', choices: [{ value: true, label: 'Yes, undo', tone: 'bad' }, { value: null, label: 'Go back' }] }))) return
    doSave(() => send(kind, id, { status: kind === 'order' ? 'IN_DELIVERY' : null }), 'Undone')
  }))
}

// ---- Community production ----

/** p: /admin/community/production. */
export function productionSimple(p, setDate, pdf) {
  const tk = ticks('cfpots', p.date)
  const pots = p.total ? Array.from({ length: p.vessels.count }, (_, i) => i) : []
  const potsDone = pots.filter((i) => tk.has(i)).length
  const pieces = p.items?.reduce((n, i) => n + (i.pieces || 0), 0)
  view().innerHTML = `${head('🔥', 'Cooking', 'Community dog food')}
    ${dayButtons(p.date, 'today')}
    ${p.total ? `
      <div class="s-hero"><small>COOK TODAY</small><b>${kgText(p.total)} <span>kg</span></b><span>${p.vessels.count} pots × ${kgText(p.vessels.kgEach)} kg</span></div>
      ${p.lateChanges.length ? `<div class="s-alert"><span aria-hidden="true">⚠️</span><div><b>CHANGED AFTER START</b><span>${p.lateChanges.map((c) => `${esc(c.spot)} ${esc(c.summary)}`).join(' · ')}</span></div></div>` : ''}
      <div class="s-items-big">${p.items.map((i) => `<div><span>${foodEmoji(i.name)}</span><h3>${esc(i.name)}</h3><b>${kgText(i.kg)} kg</b></div>`).join('')}
        ${pieces ? `<div><span>🍗</span><h3>Chicken pieces</h3><b>${kgText(pieces)}</b></div>` : ''}</div>
      ${p.locked
        ? `<div class="s-paid">🔥 Cooking started ${esc(fmtTime(p.locked.at))}${p.locked.by ? ` by ${esc(p.locked.by)}` : ''}</div>`
        : `<button type="button" class="s-main go" id="lock">🔥 Start cooking</button><p class="s-note">Tap when cooking starts. Changes after this show in red.</p>`}
      ${step(1, '🍲', 'Each pot', 'Same for every pot')}
      ${progress(potsDone, pots.length, 'pots done')}
      <div class="s-cards">${pots.map((i) => {
        const done = tk.has(i)
        return `<div class="s-card pot ${done ? 'done' : ''}"><div class="s-card-top"><span class="s-no">${done ? '✓' : i + 1}</span><div class="s-card-name"><h3>Pot ${i + 1}</h3><span>${kgText(p.vessels.kgEach)} kg food</span></div></div>
          ${done ? '' : `<div class="s-recipe-list">${p.vessels.lines.map((l) => `<div class="s-recipe-row big"><span>${foodEmoji(l.name)} ${esc(l.name)}</span><b>${esc(kgText(l.qty))} ${esc(l.unit)}</b></div>`).join('')}</div>`}
          <button type="button" class="s-main ${done ? 'undo' : 'ok'}" data-pot="${i}">${done ? '↩ Not done' : '✓ Pot done'}</button></div>`
      }).join('')}</div>
      <details class="s-recipe"><summary>Whole day total</summary>${p.dayTotal.map((l) => `<div class="s-recipe-row"><span>${foodEmoji(l.name)} ${esc(l.name)}</span><b>${esc(kgText(l.qty))} ${esc(l.unit)}</b></div>`).join('')}</details>`
      : emptyBig('😴', 'Nothing to cook this day.')}
    <div class="s-foot"><button class="ghost" id="share-pdf">⬇ <span>Share PDF</span></button></div>`
  bindDays(setDate)
  bindViewSwitch()
  bindSharePdf('share-pdf', ...pdf)
  document.getElementById('lock')?.addEventListener('click', async () => {
    if (!(await bigAsk({ emoji: '🔥', title: 'Start cooking now?', choices: [{ value: true, emoji: '🔥', label: 'Yes, start', tone: 'ok' }, { value: null, emoji: '↩', label: 'Go back' }] }))) return
    doSave(() => api('/admin/community/production/lock', { method: 'POST', body: { date: p.date, locked: true } }), 'Cooking started')
  })
  view().querySelectorAll('[data-pot]').forEach((b) => (b.onclick = () => { tk.toggle(b.dataset.pot); productionSimple(p, setDate, pdf) }))
}

// ---- Community packing & runner deliveries ----

const bagsText = (d) => {
  if (!d.packets) return `${kgText(d.kg)} kg loose`
  const parts = d.packets.parts.map((x) => `${x.count} bag${x.count === 1 ? '' : 's'} of ${kgText(x.size)} kg`)
  if (d.packets.loose) parts.push(`${kgText(d.packets.loose)} kg loose`)
  return parts.join(' + ') || `${kgText(d.kg)} kg loose`
}

/** p: /admin/community/packing. Runners (p.mine) see only their drops; packers see every route and tick bags. */
export function packingSimple(p, setDate, pdf) {
  const packer = !p.mine
  const tk = ticks('cfpack', p.date)
  const all = [...p.drops.map((d) => ({ d, pos: d.dropOrder, shop: false })), ...(p.shop ?? []).map((d) => ({ d, pos: d.pos, shop: true }))]
  const routes = [...new Map(all.map((x) => [x.d.routeId ?? 'none', x.d.route || 'No route'])).entries()]
  const isDone = (x) => (x.shop ? x.d.delivered : !!x.d.deliveredAt)
  const doneCount = all.filter(isDone).length
  const packedCount = p.drops.filter((d) => tk.has(d.spotId)).length

  const dropCard = (x, n) => {
    const d = x.d
    if (isDone(x)) {
      return `<div class="s-done-row"><span>✅ ${esc(d.name)}</span><button type="button" class="s-undo" data-undo="${x.shop ? `shop|${esc(d.kind)}|${esc(d.id)}` : `cf|${esc(d.spotId)}`}" data-name="${esc(d.name)}">↩ Undo</button></div>`
    }
    if (x.shop) {
      return `<div class="s-card shop"><div class="s-card-top"><span class="s-no">${n}</span><div class="s-card-name"><h3>${esc(d.name)}</h3><span>📍 ${esc(d.address || d.area)}</span></div><span class="s-tag shop">HOME ORDER</span></div>
        <ul class="s-items">${d.items.map((i) => `<li><b>${i.quantity} ×</b> ${esc(i.name)}</li>`).join('')}</ul>
        ${d.amountDue ? `<div class="s-collect"><span aria-hidden="true">💰</span><div><small>TAKE MONEY</small><b>${esc(rupees(d.amountDue))}</b></div></div>` : '<div class="s-paid">✅ Already paid. No money.</div>'}
        <div class="s-btn-row">${mapBtn(d.mapUrl)}${callBtn(d.phone)}</div>
        <button type="button" class="s-main ok" data-shop="${esc(d.kind)}|${esc(d.id)}|${d.amountDue}|${d.totalAmount}" data-name="${esc(d.name)}">✓ Delivered</button></div>`
    }
    const packed = tk.has(d.spotId)
    return `<div class="s-card">
      <div class="s-card-top"><span class="s-no">${n}</span><div class="s-card-name"><h3>${esc(d.name)}</h3><span>📍 ${esc(d.area || '')}</span></div><div class="s-kg"><b>${kgText(d.kg)}</b><small>kg</small></div></div>
      ${d.late?.length ? `<div class="s-alert small"><span aria-hidden="true">⚠️</span><div><b>CHANGED: ${esc(d.late.join(', '))}</b></div></div>` : ''}
      <div class="s-big-line"><span>🛍️</span><b>${esc(bagsText(d))}</b></div>
      <div class="s-small">${foodEmoji(d.itemName)} ${esc(d.itemName || '')}${d.pieces != null ? ` · 🍗 ${kgText(d.pieces)} pieces` : ''}</div>
      ${d.packingNote ? `<div class="s-memo">📝 ${esc(d.packingNote)}</div>` : ''}
      ${d.notes ? `<div class="s-memo">📝 ${esc(d.notes)}</div>` : ''}
      ${packer ? `<button type="button" class="s-pack ${packed ? 'done' : ''}" data-pack="${esc(d.spotId)}">${packed ? '✅ Packed' : '⬜ Tap when packed'}</button>` : ''}
      <div class="s-btn-row">${mapBtn(d.mapUrl)}${callBtn(d.phone)}</div>
      <button type="button" class="s-main ok" data-tick="${esc(d.spotId)}" data-name="${esc(d.name)}">✓ Delivered</button>
    </div>`
  }

  const routeBlock = ([id, name]) => {
    const list = all.filter((x) => (x.d.routeId ?? 'none') === id).sort((a, b) => a.pos - b.pos || (a.shop ? 1 : -1))
    const multiTrip = list.some((x) => (x.d.trip ?? 1) > 1)
    const tripKey = (x) => `${x.d.runnerId ?? ''}|${x.d.trip ?? 1}`
    const kgOf = (xs) => xs.reduce((s, y) => s + (y.shop ? 0 : y.d.kg), 0)
    return `<div class="s-route"><h2>🗺️ ${esc(name)}</h2><span>${list.filter(isDone).length} / ${list.length} done · ${kgText(kgOf(list))} kg</span></div>
      <div class="s-cards">${list.map((x, i) => {
        const tripHead = multiTrip && (i === 0 || tripKey(list[i - 1]) !== tripKey(x))
          ? `${i > 0 && list[i - 1].d.runnerId === x.d.runnerId ? '<div class="s-reload">🔁 Go back to kitchen. Load again.</div>' : ''}
             <div class="s-trip">🛵 Trip ${x.d.trip ?? 1}${packer && x.d.runner ? ` · ${esc(x.d.runner)}` : ''} · ${kgText(kgOf(list.filter((y) => tripKey(y) === tripKey(x))))} kg</div>` : ''
        return tripHead + dropCard(x, i + 1)
      }).join('')}</div>`
  }

  view().innerHTML = `${head(p.mine ? '🛵' : '🛍️', p.mine ? 'My deliveries' : 'Packing', 'Community dog food')}
    ${dayButtons(p.date, 'today')}
    ${all.length ? `${packer ? progress(packedCount, p.drops.length, 'packed') : ''}${progress(doneCount, all.length, 'delivered')}
      ${routes.map(routeBlock).join('')}`
      : emptyBig('😴', p.mine ? 'No deliveries for you this day.' : 'Nothing to pack this day.')}
    <div class="s-foot"><button class="ghost" id="share-pdf">⬇ <span>Share PDF</span></button></div>`
  bindDays(setDate)
  bindViewSwitch()
  bindSharePdf('share-pdf', ...pdf)
  view().querySelectorAll('[data-pack]').forEach((b) => (b.onclick = () => { tk.toggle(b.dataset.pack); packingSimple(p, setDate, pdf) }))
  view().querySelectorAll('[data-tick]').forEach((b) => (b.onclick = async () => {
    if (!(await bigAsk({ emoji: '🍲', title: `Food given at <b>${esc(b.dataset.name)}</b>?`, choices: [{ value: true, emoji: '✓', label: 'Yes, given', tone: 'ok' }, { value: null, emoji: '↩', label: 'Go back' }] }))) return
    doSave(() => api(`/admin/community/deliveries/${b.dataset.tick}/${p.date}`, { method: 'POST', body: { delivered: true } }), 'Delivered')
  }))
  view().querySelectorAll('[data-shop]').forEach((b) => (b.onclick = async () => {
    const [kind, id, due, total] = b.dataset.shop.split('|')
    let body = { status: 'DELIVERED' }
    if (kind === 'order' && Number(due) > 0) {
      body = await deliveredWithMoney(Number(due), Number(total))
      if (!body) return
    } else if (!(await bigAsk({ emoji: '📦', title: `Food given to <b>${esc(b.dataset.name)}</b>?`, choices: [{ value: true, emoji: '✓', label: 'Yes, given', tone: 'ok' }, { value: null, emoji: '↩', label: 'Go back' }] }))) return
    doSave(() => (kind === 'order'
      ? api(`/admin/orders/${id}`, { method: 'PATCH', body })
      : api(`/admin/subscription-deliveries/${id}/${p.date}`, { method: 'PUT', body: { status: 'DELIVERED' } })), 'Delivered')
  }))
  view().querySelectorAll('[data-undo]').forEach((b) => (b.onclick = async () => {
    if (!(await bigAsk({ emoji: '↩', title: `Undo <b>${esc(b.dataset.name)}</b>?`, text: 'Only if it was NOT delivered.', choices: [{ value: true, label: 'Yes, undo', tone: 'bad' }, { value: null, label: 'Go back' }] }))) return
    const [type, a, c] = b.dataset.undo.split('|')
    doSave(() => (type === 'cf'
      ? api(`/admin/community/deliveries/${a}/${p.date}`, { method: 'POST', body: { delivered: false } })
      : a === 'order'
        ? api(`/admin/orders/${c}`, { method: 'PATCH', body: { status: 'IN_DELIVERY' } })
        : api(`/admin/subscription-deliveries/${c}/${p.date}`, { method: 'PUT', body: { status: null } })), 'Undone')
  }))
}
