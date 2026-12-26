// Community food: the production sheet (kitchen) and the packing & delivery sheet (packers, runners).
import { api, ask, bindDatePicker, rupees, bindSharePdf, contactButtons, datePicker, empty, esc, fmtDay, fmtTime, icon, isOwner, pageHead, plural, refresh, save, sharePdfButton, stat, todayIST, view } from '../lib.js'
import { kg, qty } from './cf-lib.js'
import { bindPhotoThumbs, bindViewSwitch, packingSimple, photoThumb, productionSimple, simpleOn, viewSwitch } from './simple.js'

let packDate = ''
let routeFilter = 'all'
let assigning = false

let dayTimer = null
/** A kitchen screen left open past midnight moves to the new day by itself (checked once a minute). */
function followToday(date, page) {
  clearInterval(dayTimer)
  dayTimer = setInterval(() => {
    if (location.hash !== page) return clearInterval(dayTimer)
    if (todayIST() !== date) refresh()
  }, 60_000)
}

export async function cfProduction() {
  // Always today's cooking (Dipak 2026-12-21): no other day to pick, and it moves on by itself after midnight.
  const page = location.hash // before the wait, so leaving mid-load stops the timer
  const p = await api(`/admin/community/production?date=${todayIST()}`)
  followToday(p.date, page)
  if (simpleOn()) return productionSimple(p, refresh, [`/admin/community/production.pdf?date=${p.date}`, `community-production-${p.date}.pdf`, `Production ${p.date}`])
  const lockBtn = p.locked
    ? isOwner() ? `<button class="ghost" id="unlock">Unlock production</button>` : ''
    : `<button class="primary" id="lock" style="width:100%">Lock ${esc(fmtDay(p.date))} production</button>`
  const vessels = [{ ...p.vessels, label: p.vessels.items.join(' + ') }, ...p.separate.filter((x) => x.vessel).map((x) => ({ ...x, label: `${x.shortName} only` }))]
    .flatMap((v) => Array(v.count).fill(v))
  view().innerHTML = `${pageHead('Production', 'Everything the kitchen cooks today. Each vessel below shows what goes in it. Items with their own vessel are never mixed with the others.', viewSwitch() + sharePdfButton('share-pdf'))}
    ${p.total ? `<div class="stats">
      ${stat('Total to cook', kg(p.total), plural(p.drops, 'drop'), 'hot')}
      ${p.vessels.count ? stat(p.vessels.items.join(' + '), `${p.vessels.count} × ${num1(p.vessels.kgEach)} kg`, plural(p.vessels.count, 'vessel')) : ''}
      ${p.separate.map((x) => stat(x.name, x.vessel && x.count > 1 ? `${x.count} × ${num1(x.kgEach)} kg` : kg(x.kg), x.vessel ? `own ${x.count > 1 ? 'vessels' : 'vessel'}` : 'cooked separately')).join('')}
    </div>
    ${p.lateChanges.length ? `<div class="callout warn">${icon('alert')}<div><b>${plural(p.lateChanges.length, 'change')} after production was locked:</b> ${p.lateChanges.map((c) => `${esc(c.spot)} ${esc(c.summary)}`).join('; ')}. Totals below include ${p.lateChanges.length === 1 ? 'it' : 'them'}.</div></div>` : ''}
    <div class="card"><h2>By item</h2><div class="table-wrap"><table class="rows"><thead><tr><th>Item</th><th class="num">Kg</th><th class="num">Chicken pieces</th></tr></thead><tbody>
      ${p.items.map((i) => `<tr><td><b>${esc(i.name)}</b><div class="muted">${esc(i.chickenNote)}</div></td><td class="num"><b>${num1(i.kg)}</b></td><td class="num">${i.pieces == null ? '<span class="muted">—</span>' : num1(i.pieces)}</td></tr>`).join('')}
      <tr><td><b>Total</b></td><td class="num"><b>${num1(p.total)}</b></td><td class="num"><b>${p.items.some((i) => i.pieces != null) ? num1(p.items.reduce((n, i) => n + (i.pieces || 0), 0)) : ''}</b></td></tr>
    </tbody></table></div>
    ${p.items.some((i) => i.pieces == null && !i.separate) && isOwner() ? '<p class="muted" style="margin:8px 0 0">Set chicken pieces per kg for each item under Recipes &amp; costs to see piece counts.</p>' : ''}</div>
    ${vessels.length ? `<div class="section-title"><h2>Recipe per vessel</h2><span class="muted">Up to ${p.vessels.capacityKg} kg each</span></div>
    <div class="vessels">${vessels.map((v, n) => `<div class="vessel"><h3><span>Vessel ${n + 1}</span><span>${num1(v.kgEach)} kg</span></h3>
      <b>${esc(v.label)}</b><div class="cap"><div style="width:${Math.min(100, Math.round((v.kgEach / p.vessels.capacityKg) * 100))}%"></div></div>
      <table class="rows">${v.lines.map((l) => `<tr><td>${esc(l.name)}</td><td class="num"><b>${qty(l.qty, l.unit)}</b></td></tr>`).join('')}</table></div>`).join('')}</div>` : ''}
    ${p.separate.filter((x) => !x.vessel).map((x) => `<div class="section-title"><h2>${esc(x.name)}: cook separately</h2><span class="muted">${plural(x.count, 'batch', 'batches')} × ${num1(x.kgEach)} kg</span></div>
      <div class="card"><table class="rows"><thead><tr><th>For each batch</th><th class="num">Qty</th></tr></thead><tbody>${x.lines.map((l) => `<tr><td>${esc(l.name)}</td><td class="num"><b>${qty(l.qty, l.unit)}</b></td></tr>`).join('')}</tbody></table>${x.note ? `<p style="margin:10px 0 0;white-space:pre-line">${esc(x.note)}</p>` : ''}</div>`).join('')}
    <div class="grid-2" style="margin-top:14px">
      <div class="card"><h2>Whole day total</h2><table class="rows">${p.dayTotal.map((l) => `<tr><td>${esc(l.name)}</td><td class="num"><b>${qty(l.qty, l.unit)}</b></td></tr>`).join('')}</table></div>
      <div class="card"><h2>${p.locked ? 'Production locked' : 'Lock production'}</h2>
        <p class="muted">${p.locked ? `Locked ${esc(fmtTime(p.locked.at))}${p.locked.by ? ` by ${esc(p.locked.by)}` : ''}. Changes after this show as late on the packing sheet.` : 'Lock when cooking starts. Later calendar changes still save, but show as late on the packing sheet.'}</p>
        <div style="margin-top:10px">${lockBtn}</div></div>
    </div>
    <details class="card" style="margin-top:14px"><summary><b>Recipe by item</b> <span class="muted">(for checking)</span></summary>
      ${p.items.map((i) => `<h3 style="margin-top:12px">${esc(i.name)} · ${num1(i.kg)} kg</h3><table class="rows">${i.lines.map((l) => `<tr><td>${esc(l.name)}</td><td class="num">${qty(l.qty, l.unit)}</td></tr>`).join('')}</table>`).join('')}
    </details>`
    : empty('Nothing to cook today.', 'bowl')}`
  bindViewSwitch()
  bindSharePdf('share-pdf', `/admin/community/production.pdf?date=${p.date}`, `community-production-${p.date}.pdf`, `Production ${p.date}`)
  const lock = (locked) => save(() => api('/admin/community/production/lock', { method: 'POST', body: { date: p.date, locked } }), locked ? 'Production locked' : 'Unlocked')
  document.getElementById('lock')?.addEventListener('click', () => lock(true))
  document.getElementById('unlock')?.addEventListener('click', () => lock(false))
}

const num1 = (n) => Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })
const packText = (d) => {
  const parts = d.packets ? [...d.packets.parts.map((x) => `${x.count} × ${num1(x.size)} kg`), d.packets.loose ? `${num1(d.packets.loose)} kg loose` : ''].filter(Boolean).join(' + ') : ''
  return parts || 'Loose'
}

export async function cfPacking() {
  packDate ||= todayIST()
  const p = await api(`/admin/community/packing?date=${packDate}`)
  if (simpleOn()) return packingSimple(p, (d) => { packDate = d; refresh() }, [`/admin/community/packing.pdf?date=${p.date}`, `community-packing-${p.date}.pdf`, `Packing ${p.date}`])
  const shopAll = p.shop ?? []
  const routes = [...new Map([...p.drops, ...shopAll].map((d) => [d.routeId ?? 'none', d.route])).entries()]
  if (routeFilter !== 'all' && !routes.some(([id]) => id === routeFilter)) routeFilter = 'all'
  const shown = p.drops.filter((d) => routeFilter === 'all' || (d.routeId ?? 'none') === routeFilter)
  const shopShown = shopAll.filter((d) => routeFilter === 'all' || (d.routeId ?? 'none') === routeFilter)
  const doneCount = (list) => list.filter((d) => d.deliveredAt || d.delivered).length
  // Home pet food (shop) delivery riding on this route: hand over the order, collect any money due.
  const shopCard = (d, n) => `<div class="drop shop ${d.delivered ? 'done' : ''}">
      <div class="no">${d.delivered ? icon('check') : n}</div>
      <div><h3>${esc(d.name)} <span class="pill orange">Shop</span></h3><span class="muted">${esc(d.address || d.area)}${p.mine ? '' : d.runner ? ` · ${esc(d.runner)}` : ''}</span>
        <div class="pack"><b>Hand over:</b> ${esc(d.items.map((i) => `${i.quantity > 1 ? `${i.quantity} × ` : ''}${i.name}`).join(', '))}${d.amountDue ? `<br><b>Collect:</b> ${rupees(d.amountDue)}` : '<br><span class="muted">Paid</span>'}</div></div>
      <div class="kgbig">${d.amountDue ? `<small>₹</small>${Math.round(d.amountDue / 100)}` : ''}</div>
      <div class="acts">
        ${photoThumb(d.photo)}
        ${d.delivered ? `<button class="small ok" disabled>${icon('check')} Delivered</button>` : `<button class="small ghost" data-shopdone="${esc(d.kind)}|${esc(d.id)}|${d.amountDue}|${d.totalAmount}">${icon('check')} Delivered</button>`}
        ${d.mapUrl ? `<a class="btn small ghost" href="${esc(d.mapUrl)}" target="_blank" rel="noopener">${icon('nav')} Navigate</a>` : ''}
        ${d.phone ? contactButtons(d.phone) : ''}
      </div></div>`
  const runnerSelect = (attrs, value) => `<select ${attrs}><option value="">No runner</option>${p.runners.map((r) => `<option value="${esc(r.id)}" ${r.id === value ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select>`
  const card = (d, n) => `<div class="drop ${d.deliveredAt ? 'done' : ''}">
      <div class="no">${d.deliveredAt ? icon('check') : n}</div>
      <div><h3>${esc(d.name)}</h3><span class="muted">${esc([d.area, d.itemName].filter(Boolean).join(' · '))}${p.mine ? '' : d.runner ? ` · ${esc(d.runner)}` : ''}</span>
        <div class="pack"><b>Pack:</b> ${esc(packText(d))}${d.packingNote ? ` · ${esc(d.packingNote)}` : ''}${d.pieces != null ? `<br><b>Chicken:</b> ${num1(d.pieces)} pieces` : ''}${d.notes ? `<br><span class="muted">${esc(d.notes)}</span>` : ''}</div>
        ${d.late.length ? `<div class="late">Changed after lock: ${esc(d.late.join('; '))}</div>` : ''}</div>
      <div class="kgbig">${num1(d.kg)}<small> kg</small></div>
      <div class="acts">
        ${photoThumb(d.photo)}
        <button class="small ${d.deliveredAt ? 'ok' : 'ghost'}" data-tick="${esc(d.spotId)}" data-on="${d.deliveredAt ? 0 : 1}">${icon('check')} ${d.deliveredAt ? `Delivered ${esc(new Date(d.deliveredAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }))}` : 'Mark delivered'}</button>
        ${d.mapUrl ? `<a class="btn small ghost" href="${esc(d.mapUrl)}" target="_blank" rel="noopener">${icon('nav')} Navigate</a>` : ''}
        ${d.phone ? contactButtons(d.phone) : ''}
        ${assigning ? runnerSelect(`data-runner="${esc(d.spotId)}" aria-label="Runner for ${esc(d.name)}"`, d.runnerId) : ''}
      </div></div>`
  const groups = routes.filter(([id]) => routeFilter === 'all' || id === routeFilter).map(([id, name]) => {
    const list = shown.filter((d) => (d.routeId ?? 'none') === id)
    const shopHere = shopShown.filter((d) => (d.routeId ?? 'none') === id)
    const both = [...list.map((d) => ({ d, pos: d.dropOrder, shop: false })), ...shopHere.map((d) => ({ d, pos: d.pos, shop: true }))].sort((a, b) => a.pos - b.pos || (a.shop ? 1 : -1))
    const runners = [...new Set([...list, ...shopHere].map((d) => d.runner).filter(Boolean))]
    const multiTrip = [...list, ...shopHere].some((d) => (d.trip ?? 1) > 1)
    return `<div class="route-head"><h2>${esc(name)} <span class="muted" style="font-size:14px">${doneCount([...list, ...shopHere])}/${list.length + shopHere.length} delivered · ${kg(list.reduce((n, d) => n + d.kg, 0))}${multiTrip ? ` · scooter ${kg(p.capacityKg)} a trip` : ''}${!p.mine && runners.length ? ` · ${esc(runners.join(', '))}` : ''}</span></h2>
      ${assigning ? runnerSelect(`data-route-runner="${esc(id)}" aria-label="Runner for the whole route"`, '').replace('No runner', 'Give whole route to…') : ''}</div>
      <div class="drops">${both.map((x, i) => {
        // Scooter trips: a header where a runner's next trip starts (reload at the kitchen in between).
        const tripKey = (y) => `${y.d.runnerId ?? ''}|${y.d.trip ?? 1}`
        const head = multiTrip && (i === 0 || tripKey(both[i - 1]) !== tripKey(x))
          ? `<div class="trip-head">${i > 0 && both[i - 1].d.runnerId === x.d.runnerId ? `${icon('pin')} Back to kitchen, reload · ` : ''}<b>Trip ${x.d.trip ?? 1}</b>${runners.length > 1 && x.d.runner ? ` · ${esc(x.d.runner)}` : ''} · ${kg(both.filter((y) => tripKey(y) === tripKey(x)).reduce((n, y) => n + (y.d.kg ?? 0), 0))}</div>` : ''
        return head + (x.shop ? shopCard(x.d, i + 1) : card(x.d, i + 1))
      }).join('')}</div>`
  }).join('')
  const totalKg = shown.reduce((n, d) => n + d.kg, 0)
  view().innerHTML = `${pageHead(p.mine ? 'My deliveries' : 'Packing & delivery', p.mine ? 'The drops given to you. Tick each one when it is handed over.' : 'Route sheets for one day: what to pack for each customer, and who delivers it.', viewSwitch() + sharePdfButton('share-pdf'))}
    ${datePicker('kdate', p.date)}
    ${p.drops.length || shopAll.length ? `${routes.length > 1 ? `<div class="chips" style="margin-bottom:12px"><button class="chip ${routeFilter === 'all' ? 'on' : ''}" data-route="all">All <b>${doneCount(p.drops)}/${p.drops.length}</b></button>${routes.map(([id, name]) => {
      const list = p.drops.filter((d) => (d.routeId ?? 'none') === id)
      return `<button class="chip ${routeFilter === id ? 'on' : ''}" data-route="${esc(id)}">${esc(name)} <b>${doneCount(list)}/${list.length}</b></button>`
    }).join('')}</div>` : ''}
    <div class="stats">${stat(routeFilter === 'all' ? 'To pack' : routes.find(([id]) => id === routeFilter)?.[1] ?? '', kg(totalKg), plural(shown.length, 'drop'), 'hot')}${stat('Delivered', `${doneCount(shown)} of ${shown.length}`, kg(shown.filter((d) => d.deliveredAt).reduce((n, d) => n + d.kg, 0)) + ' handed over')}</div>
    ${p.canAssign ? `<div class="toolbar"><button class="small ${assigning ? '' : 'ghost'}" id="assign">${assigning ? 'Done choosing runners' : 'Choose runners'}</button>${assigning ? '<span class="muted">Runners only see the drops you give them. Routes keep their usual runner unless you change it here for the day.</span>' : ''}</div>` : ''}
    ${groups}` : empty(p.mine ? 'No drops given to you for this day.' : 'No drops for this day.', 'truck')}`
  bindDatePicker('kdate', p.date, (d) => { packDate = d; refresh() })
  bindViewSwitch()
  bindPhotoThumbs()
  bindSharePdf('share-pdf', `/admin/community/packing.pdf?date=${p.date}${routeFilter !== 'all' ? `&route=${encodeURIComponent(routeFilter)}` : ''}`, `community-packing-${p.date}.pdf`, `Packing ${p.date}`)
  view().querySelectorAll('[data-shopdone]').forEach((b) => (b.onclick = async () => {
    const [kind, id, due, total] = b.dataset.shopdone.split('|')
    const collect = kind === 'order' && Number(due) > 0
    if (collect && !ask(`Delivered and collected ${rupees(Number(due))} in cash? (If paid by UPI, record it under Orders instead.)`)) return
    await save(() => (kind === 'order'
      ? api(`/admin/orders/${id}`, { method: 'PATCH', body: collect ? { status: 'DELIVERED', paidAmount: Number(total), paymentMethod: 'CASH' } : { status: 'DELIVERED' } })
      : api(`/admin/subscription-deliveries/${id}/${p.date}`, { method: 'PUT', body: { status: 'DELIVERED' } })), 'Marked delivered')
  }))
  view().querySelectorAll('[data-route]').forEach((b) => (b.onclick = () => { routeFilter = b.dataset.route; refresh() }))
  document.getElementById('assign')?.addEventListener('click', () => { assigning = !assigning; refresh() })
  view().querySelectorAll('[data-tick]').forEach((b) => (b.onclick = async () => {
    const on = b.dataset.on === '1'
    if (!on && !ask('Mark this drop as not delivered?')) return
    await save(() => api(`/admin/community/deliveries/${b.dataset.tick}/${p.date}`, { method: 'POST', body: { delivered: on } }), on ? 'Marked delivered' : 'Marked not delivered')
  }))
  const setRunner = (spotIds, runnerId) => save(() => api('/admin/community/deliveries/runner', { method: 'PUT', body: { date: p.date, spotIds, runnerId: runnerId || null } }), 'Runner saved')
  view().querySelectorAll('[data-runner]').forEach((s) => (s.onchange = () => setRunner([s.dataset.runner], s.value)))
  view().querySelectorAll('[data-route-runner]').forEach((s) => (s.onchange = () => {
    if (!s.value) return
    setRunner(p.drops.filter((d) => (d.routeId ?? 'none') === s.dataset.routeRunner).map((d) => d.spotId), s.value)
  }))
}
