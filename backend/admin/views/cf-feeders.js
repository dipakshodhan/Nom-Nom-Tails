// Community food feeders (bills and their feeding spots), delivery routes, and the import from the Google Sheet.
import { addDays, api, ask, bindDatePicker, contactButtons, datePicker, empty, esc, fmtDay, icon, openForm, pageHead, plural, refresh, rupees, save, stat, toast, todayIST, view } from '../lib.js'
import { bindRules, curMonth, dialogForm, money, num, parseTable, readRules, ruleRow, toPaise, val } from './cf-lib.js'

let search = ''
let showOff = false

export async function cfFeeders() {
  const f = await api('/admin/community/feeders')
  const shown = () => {
    const q = search.trim().toLowerCase()
    return f.accounts.filter((a) => (showOff || (a.isActive && !idle(a))) && (!q || `${a.name} ${a.phone} ${a.spots.map((s) => `${s.name} ${s.area}`).join(' ')}`.toLowerCase().includes(q)))
  }
  // A bill with no kg booked this month on any spot is inactive for the month.
  const idle = (a) => a.spots.every((s) => !(s.monthKg > 0))
  const itemName = (id) => f.items.find((i) => i.id === id)?.shortName ?? ''
  const spotHtml = (s) => `<div class="spot"><div class="spot-head"><div><b>${esc(s.name)}</b> ${s.isActive ? '' : '<span class="pill off">Off</span>'}
      <div class="muted">${esc([itemName(s.itemId), `${money(s.pricePaise)}/kg`, s.route || 'No route', s.area].filter(Boolean).join(' · '))}</div></div>
      <span class="pill ${s.todayKg ? 'on' : ''}">Today ${num(s.todayKg)} kg</span></div>
    <div class="muted">${s.schedule.length ? esc(s.schedule.map((r) => r.text).join(' + ')) : 'No schedule'}${s.upcoming.length ? ` · from ${esc(s.upcoming[0].startDate)}: ${esc(s.upcoming.filter((r) => r.startDate === s.upcoming[0].startDate).map((r) => r.text).join(' + '))}` : ''}</div>
    ${s.packingNote || s.packetSizes.length ? `<div class="muted">Packing: ${esc([s.packetSizes.length ? `${s.packetSizes.join(' + ')} kg packets` : '', s.packingNote].filter(Boolean).join(' · '))}</div>` : ''}
    <div class="item-actions"><button class="small" data-sched="${esc(s.id)}">${icon('calendar')} Schedule</button><button class="small ghost" data-spot="${esc(s.id)}">Edit spot</button>
      ${s.mapUrl ? `<a class="btn small ghost" href="${esc(s.mapUrl)}" target="_blank" rel="noopener">${icon('pin')} Map</a>` : ''}</div></div>`
  view().innerHTML = `${pageHead('Customers', 'Each bill can have one or more feeding spots. Each spot is its own drop with its own item, price, route and schedule.',
    `<button class="ghost" id="import">${icon('download')} Import from sheet</button><button class="primary" id="add">${icon('plus')} Add customer</button>`)}
    <div class="toolbar"><input id="q" placeholder="Search name, phone or area" value="${esc(search)}"><label class="check"><input type="checkbox" id="off" ${showOff ? 'checked' : ''}> Show inactive and switched-off</label>
      <span class="muted" id="fcount"></span></div>
    <div id="flist"></div>`
  // Only the cards are redrawn while searching, so the search box (and the phone keyboard) stays put.
  const all = f.accounts.flatMap((a) => a.spots)
  const list$ = document.getElementById('flist')
  const drawList = () => {
    const list = shown()
    document.getElementById('fcount').innerHTML = `${plural(list.length, 'bill')} · ${plural(list.reduce((n, a) => n + a.spots.length, 0), 'spot')}`
    list$.innerHTML = `${list.length ? `<div class="grid-2">${list.map((a) => `<div class="card" style="display:grid;gap:10px">
      <div class="spot-head"><div><h2>${esc(a.name)} ${a.isActive ? (idle(a) ? '<span class="pill off">Inactive this month</span>' : '') : '<span class="pill off">Off</span>'}</h2>
        <span class="muted">${esc([a.phone, a.spots.length > 1 ? `${a.spots.length} spots on one bill` : '', a.deliveryChargePaise ? `${money(a.deliveryChargePaise)}/day delivery` : '', a.gstPct ? `${a.gstPct}% GST` : ''].filter(Boolean).join(' · '))}</span></div>
        <div class="item-actions"><button class="small ghost" data-acc="${esc(a.id)}">Edit bill</button></div></div>
      ${a.notes ? `<p class="muted" style="margin:0">${esc(a.notes)}</p>` : ''}
      ${a.spots.map(spotHtml).join('')}
      <div class="item-actions"><button class="small ghost" data-addspot="${esc(a.id)}">${icon('plus')} Add a spot to this bill</button>${a.phone ? contactButtons(a.phone) : ''}</div>
    </div>`).join('')}</div>` : empty(f.accounts.length ? 'No customers match.' : 'No customers yet. Add one, or import this month from the Google Sheet.', 'heart')}`
    list$.querySelectorAll('[data-spot]').forEach((b) => (b.onclick = () => spotForm(f, all.find((s) => s.id === b.dataset.spot))))
    list$.querySelectorAll('[data-addspot]').forEach((b) => (b.onclick = () => spotForm(f, null, b.dataset.addspot)))
    list$.querySelectorAll('[data-sched]').forEach((b) => (b.onclick = () => scheduleForm(all.find((s) => s.id === b.dataset.sched))))
    list$.querySelectorAll('[data-acc]').forEach((b) => (b.onclick = () => accountForm(f.accounts.find((a) => a.id === b.dataset.acc))))
  }
  drawList()
  const q$ = document.getElementById('q')
  q$.oninput = () => { search = q$.value; drawList() }
  document.getElementById('off').onchange = (e) => { showOff = e.target.checked; drawList() }
  document.getElementById('add').onclick = () => spotForm(f, null, null)
  document.getElementById('import').onclick = () => importDialog()
}

async function accountForm(a) {
  const v = await openForm(`Bill · ${a.name}`, [
    { name: 'name', label: 'Name on the bill', value: a.name, required: true },
    { name: 'phone', label: 'Phone (for WhatsApp reminders)', value: a.phone, inputmode: 'tel' },
    { name: 'delivery', label: 'Delivery charge per delivery day (₹)', value: a.deliveryChargePaise / 100, type: 'number', step: '0.01' },
    { name: 'gst', label: 'GST %', value: a.gstPct, type: 'number', step: '0.01', help: 'Leave at 0 while GST is not charged on community food.' },
    { name: 'openingMonth', label: 'First month in the app', value: a.openingMonth, type: 'month' },
    { name: 'opening', label: 'Balance brought into the first month (₹, minus for credit)', value: a.openingBalancePaise / 100, type: 'number', step: '0.01' },
    { name: 'notes', label: 'Notes', value: a.notes, type: 'textarea' },
    { name: 'active', label: 'Bill is active', value: a.isActive, type: 'checkbox' },
  ])
  if (!v) return
  save(() => api(`/admin/community/accounts/${a.id}`, { method: 'PATCH', body: {
    name: v.name, phone: v.phone, notes: v.notes, deliveryChargePaise: toPaise(v.delivery), gstPct: Number(v.gst || 0),
    openingMonth: v.openingMonth, openingBalancePaise: toPaise(v.opening), isActive: v.active,
  } }))
}

async function spotForm(f, s, accountId) {
  const isNew = !s
  const acc = f.accounts.find((a) => a.id === (s?.accountId ?? accountId))
  const start = todayIST()
  const form = await dialogForm(isNew ? (acc ? `Add a spot to ${acc.name}` : 'Add customer') : `Edit ${s.name}`, `
    <div class="row-2"><label>Spot name<input name="name" value="${esc(s?.name ?? (acc ? `${acc.name} 2` : ''))}" required maxlength="100"></label>
      <label>Bill<select name="accountId"><option value="">${isNew ? 'New bill with this name' : 'Keep'}</option>${f.accounts.map((a) => `<option value="${esc(a.id)}" ${a.id === acc?.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label></div>
    <div class="row-2"><label>Item<select name="itemId">${f.items.map((i) => `<option value="${esc(i.id)}" data-price="${i.pricePaise}" ${i.id === s?.itemId ? 'selected' : ''}>${esc(i.name)}</option>`).join('')}</select></label>
      <label>Price per kg (₹)<input name="price" type="number" step="0.01" min="0" inputmode="decimal" value="${s ? s.pricePaise / 100 : f.items[0] ? f.items[0].pricePaise / 100 : ''}" required></label></div>
    <div class="row-2"><label>Area<input name="area" value="${esc(s?.area ?? '')}" maxlength="100"></label><label>Phone<input name="phone" inputmode="tel" value="${esc(s?.phone ?? acc?.phone ?? '')}" maxlength="20"></label></div>
    <div class="row-2"><label>Route<select name="routeId"><option value="">No route</option>${f.routes.map((r) => `<option value="${esc(r.id)}" ${r.id === s?.routeId ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></label>
      <label>Map link<input name="mapUrl" type="url" value="${esc(s?.mapUrl ?? '')}" placeholder="https://maps.app.goo.gl/…"></label></div>
    <div class="row-2"><label>Packet sizes (kg)<input name="packets" value="${esc(s?.packetSizes?.join(', ') ?? '')}" placeholder="e.g. 5 or 3.5, 1"></label>
      <label>Packing note<input name="packingNote" value="${esc(s?.packingNote ?? '')}" maxlength="200" placeholder="e.g. separate bag for the temple"></label></div>
    <label>Notes for the team<input name="notes" value="${esc(s?.notes ?? '')}" maxlength="500"></label>
    ${isNew ? `<h4 class="form-section">Schedule</h4><label>Starts<input type="date" name="start" value="${start}"></label><div class="rules">${ruleRow()}</div>
      <button type="button" class="small ghost" data-add-rule>${icon('plus')} Add another part (e.g. different kg on alternate days)</button>`
      : `<label class="check"><input type="checkbox" name="active" ${s.isActive ? 'checked' : ''}> <span>Spot is active</span></label>`}`, {
    wide: true,
    bind: (form) => {
      if (isNew) bindRules(form, start)
      const item = form.querySelector('[name=itemId]')
      if (isNew) item.onchange = () => { form.querySelector('[name=price]').value = Number(item.selectedOptions[0].dataset.price) / 100 }
    },
  })
  if (!form) return
  const body = {
    name: val(form, 'name'), itemId: val(form, 'itemId'), pricePaise: toPaise(val(form, 'price')), area: val(form, 'area'), phone: val(form, 'phone'),
    routeId: val(form, 'routeId') || null, mapUrl: val(form, 'mapUrl'), packetSizes: val(form, 'packets').split(/[^0-9.]+/).filter(Boolean).map(Number),
    packingNote: val(form, 'packingNote'), notes: val(form, 'notes'),
  }
  try {
    if (isNew) {
      const accountId = val(form, 'accountId')
      const rules = readRules(form).filter((r) => r.kg > 0)
      await api('/admin/community/spots', { method: 'POST', body: { ...body, ...(accountId ? { accountId } : { newAccount: true }), schedule: rules.length ? { startDate: val(form, 'start'), rules } : undefined } })
    } else {
      const accountId = val(form, 'accountId')
      await api(`/admin/community/spots/${s.id}`, { method: 'PATCH', body: { ...body, ...(accountId ? { accountId } : {}), isActive: form.querySelector('[name=active]').checked } })
    }
    toast('Saved')
    refresh()
  } catch (err) { toast(err.message) }
}

async function scheduleForm(s) {
  const start = todayIST()
  const cur = s.upcoming.length ? s.upcoming.filter((r) => r.startDate === s.upcoming[0].startDate) : s.schedule
  const form = await dialogForm(`Schedule · ${s.name}`, `
    <p class="muted">Now: ${esc(s.schedule.map((r) => r.text).join(' + ') || 'no schedule')}. A new schedule applies from its start date onwards; days you changed one by one on the calendar stay as they are.</p>
    <label>New schedule starts<input type="date" name="start" value="${start}" required></label>
    <div class="rules">${(cur.length ? cur : [undefined]).map((r, i) => ruleRow(r ? { ...r } : undefined, i)).join('')}</div>
    <button type="button" class="small ghost" data-add-rule>${icon('plus')} Add another part</button>
    <label class="check"><input type="checkbox" name="stop"> <span>Stop deliveries from this date</span></label>`, { submit: 'Save schedule', bind: (f) => bindRules(f, start) })
  if (!form) return
  const stop = form.querySelector('[name=stop]').checked
  const rules = stop ? [] : readRules(form).filter((r) => r.kg > 0)
  if (!stop && !rules.length) return toast('Enter the kg, or tick Stop deliveries')
  save(() => api(`/admin/community/spots/${s.id}/schedule`, { method: 'PUT', body: { startDate: val(form, 'start'), rules } }), 'Schedule saved')
}

// ---------------------------------------------------------------- routes

let routeDate = ''
let pinsAsked = false

export async function cfRoutes() {
  routeDate ||= addDays(todayIST(), 1)
  const [r, f] = await Promise.all([api(`/admin/community/routes?date=${routeDate}`), api('/admin/community/feeders')])
  // Look up map pins for drops whose map link is new (once per visit; the page redraws when done).
  if (!pinsAsked && r.spots.some((s) => s.hasLink && !s.pinTried)) {
    pinsAsked = true
    api('/admin/community/pins', { method: 'POST' }).then((x) => x.checked && refresh()).catch(() => {})
  }
  const state = [...r.routes.map((x) => ({ ...x, spots: r.spots.filter((s) => s.routeId === x.id) })), { id: null, name: 'No route', spots: r.spots.filter((s) => !s.routeId) }]
  // Each shop stop sits after the drop just before it on its route.
  const anchor = (x) => r.spots.filter((s) => s.routeId === x.routeId && s.dropOrder <= x.pos).sort((a, b) => b.dropOrder - a.dropOrder)[0]?.id ?? ''
  const shop = r.shop.map((x) => ({ ...x, after: anchor(x) })).sort((a, b) => a.pos - b.pos)
  const routeName = (id) => state.find((x) => x.id === id)?.name ?? 'No route'
  const pinned = r.spots.filter((s) => s.pinned).length
  const withLink = r.spots.filter((s) => s.hasLink).length
  let dirty = false
  const routeOptions = (sel) => state.map((o) => `<option value="${esc(o.id ?? '')}" ${o.id === sel ? 'selected' : ''}>${esc(o.name)}</option>`).join('')
  const shopRow = (x, n) => `<div class="drop-row shop-row"><span class="ord">${n}</span><div><b>${esc(x.name)}</b> <span class="pill orange">Shop</span>
      <div class="muted">${esc([x.area, x.items.map((i) => `${i.quantity > 1 ? `${i.quantity} × ` : ''}${i.name}`).join(', '), x.amountDue ? `${rupees(x.amountDue)} to collect` : 'Paid'].filter(Boolean).join(' · '))}</div>
      <div class="muted">${x.placed ? 'Stays on this route every day' : 'Nearest route for now: pick one to keep it'}</div></div>
      <div class="mini-btns"><select data-shop="${esc(x.kind)}|${esc(x.id)}" aria-label="Route for ${esc(x.name)}">${x.placed ? '' : '<option value="-" selected disabled>Keep on…</option>'}${routeOptions(x.placed ? x.routeId : '-')}</select></div></div>`
  const cap = r.kitchen.capacityKg || 120
  const draw = () => {
    view().innerHTML = `${pageHead('Delivery routes', 'Put the routes and the drops on each route in the order they are driven. Move a drop to another route with its menu.',
      `<button class="ghost" id="kitchen">${icon('pin')} Kitchen & scooter</button><button class="ghost" id="addroute">${icon('plus')} New route</button><button class="primary" id="saveorder" ${dirty ? '' : 'disabled'}>Save order</button>`)}
      ${datePicker('rdate', r.date)}
      ${dirty ? `<div class="callout">${icon('alert')}<div>You have moved drops. Tap <b>Save order</b> to keep it.</div></div>` : ''}
      <div class="callout soft">${icon('pin')}<div>${r.kitchen.set ? '<b>Routes start from the kitchen.</b>' : '<b>Set the kitchen location</b> so suggested routes start there.'} The scooter carries <b>${num(cap)} kg</b> a trip; heavier routes go back to the kitchen to reload.
        ${pinned} of ${r.spots.length} drops have a map pin${withLink > pinned ? ` (${withLink - pinned} map links could not be read)` : ''}. <b>Suggest best order</b> uses only drops with food on the day picked above, plus that day's shop deliveries.</div></div>
      ${shop.length ? `<div class="card shop-card"><div class="spot-head"><h2>Shop deliveries <span class="muted" style="font-size:14px">${plural(shop.length, 'drop')}</span></h2></div>
        <p class="muted" style="margin:2px 0 6px">Each customer's home pet food goes on the route you pick here and <b>stays on it every day</b> until you change it. Customers you haven't placed yet go on the nearest route. The runner delivers both from one list.</p>
        <div class="route-list">${shop.map((x) => shopRow(x, '🛍️')).join('')}</div></div>` : ''}
      <div class="grid-2 route-list">${state.filter((x) => x.id || x.spots.length || shop.some((y) => !y.routeId)).map((rt, ri) => {
        const live = rt.spots.filter((s) => s.monthKg > 0)
        const idle = rt.spots.filter((s) => s.monthKg <= 0)
        const shopHere = shop.filter((x) => (x.routeId ?? null) === rt.id)
        const todayCount = live.filter((s) => s.kg > 0).length + shopHere.length
        const dayKg = live.reduce((t, s) => t + (s.kg > 0 ? s.kg : 0), 0)
        let n = 0
        const rows = [...shopHere.filter((x) => !x.after || !live.some((s) => s.id === x.after)).map((x) => shopRow(x, ++n)),
          ...live.flatMap((s) => {
            const si = rt.spots.indexOf(s)
            const row = `<div class="drop-row ${s.kg > 0 ? '' : 'no-food'}"><span class="ord">${s.kg > 0 ? ++n : '–'}</span><div><b>${esc(s.name)}</b> ${s.isActive ? '' : '<span class="pill off">Off</span>'}<div class="muted">${esc(s.area)}${s.kg > 0 ? ` · ${num(s.kg)} kg` : ' · no food this day'}${s.hasLink && !s.pinned && s.pinTried ? ' · map link not readable' : !s.hasLink ? ' · no map link' : ''}</div></div>
          <div class="mini-btns"><button class="icon-btn" data-move="${ri}|${si}|-1" aria-label="Move up" ${si === 0 ? 'disabled' : ''}><span class="rot-up">${icon('left')}</span></button>
            <button class="icon-btn" data-move="${ri}|${si}|1" aria-label="Move down" ${si === rt.spots.length - 1 ? 'disabled' : ''}><span class="rot-up">${icon('right')}</span></button>
            <select data-to="${ri}|${si}" aria-label="Move ${esc(s.name)} to route"><option value="">Move to…</option>${state.map((o, oi) => (oi === ri ? '' : `<option value="${oi}">${esc(o.name)}</option>`)).join('')}</select></div></div>`
            return [row, ...shopHere.filter((x) => x.after === s.id).map((x) => shopRow(x, ++n))]
          })]
        return `<div class="card">
        <div class="spot-head"><h2>${esc(rt.name)} <span class="muted" style="font-size:14px">${plural(todayCount, 'drop')} this day${shopHere.length ? ` · ${shopHere.length} shop` : ''}${dayKg ? ` · ${num(dayKg)} kg` : ''}${dayKg > cap ? ` · <b class="trip-warn">${Math.ceil(dayKg / cap)}+ scooter trips</b>` : ''}</span></h2>
          ${rt.id ? `<div class="mini-btns"><button class="icon-btn" data-rmove="${ri}|-1" aria-label="Move route up" ${ri === 0 ? 'disabled' : ''}><span class="rot-up">${icon('left')}</span></button>
            <button class="icon-btn" data-rmove="${ri}|1" aria-label="Move route down" ${ri >= state.length - 2 ? 'disabled' : ''}><span class="rot-up">${icon('right')}</span></button>
            <button class="small ghost" data-redit="${esc(rt.id)}">Edit</button></div>` : ''}</div>
        ${rt.id ? `<p class="muted" style="margin:2px 0 6px">Usual runner: ${esc(f.runners.find((u) => u.id === rt.defaultRunnerId)?.name ?? 'none')}</p>` : ''}
        ${todayCount > 1 ? `<div style="margin:4px 0 8px"><button class="small" data-suggest="${esc(rt.id ?? 'none')}" ${dirty ? 'disabled title="Save your order first"' : ''}>${icon('nav')} Suggest best order</button></div>` : ''}
        ${rows.join('') || '<p class="muted">No drops with orders this month.</p>'}
        ${idle.length ? `<details class="idle"><summary class="muted">Inactive this month (${idle.length}): no orders</summary>${idle.map((s) => `<div class="drop-row no-food"><span class="ord">–</span><div><b>${esc(s.name)}</b><div class="muted">${esc(s.area)}</div></div>
          <div class="mini-btns"><select data-to="${ri}|${rt.spots.indexOf(s)}" aria-label="Move ${esc(s.name)} to route"><option value="">Move to…</option>${state.map((o, oi) => (oi === ri ? '' : `<option value="${oi}">${esc(o.name)}</option>`)).join('')}</select></div></div>`).join('')}</details>` : ''}
      </div>`
      }).join('')}</div>`
    bindDatePicker('rdate', r.date, (d) => { routeDate = d; refresh() })
    document.getElementById('saveorder').onclick = () => save(async () => {
      await api('/admin/community/routes-order', { method: 'PUT', body: { routes: state.map((x) => ({ id: x.id, spotIds: x.spots.map((s) => s.id) })) } })
    }, 'Route order saved')
    document.getElementById('addroute').onclick = () => routeForm(f.runners)
    document.getElementById('kitchen').onclick = () => kitchenForm(r.kitchen)
    view().querySelectorAll('[data-suggest]').forEach((b) => (b.onclick = () => suggestDialog(b.dataset.suggest, r.date, routeName(b.dataset.suggest === 'none' ? null : b.dataset.suggest))))
    view().querySelectorAll('[data-shop]').forEach((sel) => (sel.onchange = () => {
      const [kind, id] = sel.dataset.shop.split('|')
      save(() => api('/admin/community/shop-stops', { method: 'PUT', body: { date: r.date, kind, id, routeId: sel.value || null } }), 'Moved')
    }))
    view().querySelectorAll('[data-redit]').forEach((b) => (b.onclick = () => routeForm(f.runners, r.routes.find((x) => x.id === b.dataset.redit), state.find((x) => x.id === b.dataset.redit).spots.length)))
    view().querySelectorAll('[data-rmove]').forEach((b) => (b.onclick = () => {
      const [ri, d] = b.dataset.rmove.split('|').map(Number)
      ;[state[ri], state[ri + d]] = [state[ri + d], state[ri]]
      dirty = true
      draw()
    }))
    view().querySelectorAll('[data-move]').forEach((b) => (b.onclick = () => {
      const [ri, si, d] = b.dataset.move.split('|').map(Number)
      const list = state[ri].spots
      ;[list[si], list[si + d]] = [list[si + d], list[si]]
      dirty = true
      draw()
    }))
    view().querySelectorAll('[data-to]').forEach((s) => (s.onchange = () => {
      if (s.value === '') return
      const [ri, si] = s.dataset.to.split('|').map(Number)
      const [spot] = state[ri].spots.splice(si, 1)
      state[Number(s.value)].spots.push(spot)
      dirty = true
      draw()
    }))
  }
  draw()
}

async function kitchenForm(k) {
  const v = await openForm('Kitchen & scooter', [
    { name: 'mapUrl', label: 'Google Maps link of the kitchen', value: k.mapUrl, required: true, help: 'Open the kitchen in Google Maps, tap Share and paste the link. Suggested routes start here.' },
    { name: 'capacityKg', label: 'Scooter carries (kg of food per trip)', type: 'number', step: '1', min: 1, max: 2000, required: true, value: k.capacityKg || 120, inputmode: 'numeric',
      help: 'A route with more food than this is split into trips, going back to the kitchen to reload in between.' },
  ])
  if (!v) return
  save(() => api('/admin/community/kitchen', { method: 'PUT', body: { mapUrl: v.mapUrl.trim(), capacityKg: Number(v.capacityKg) } }), 'Saved')
}

const tripHead = (t, trips, reload) => `<div class="trip-head">${reload ? `${icon('pin')} Back to kitchen, reload · ` : ''}<b>Trip ${t}</b> · ${num(trips.find((x) => x.trip === t)?.kg ?? 0)} kg</div>`

async function suggestDialog(routeId, date, name) {
  toast('Working out the best order…')
  const s = await api(`/admin/community/routes/${routeId}/suggest?date=${date}`)
  const saves = Math.round((s.kmNow - s.kmSuggested) * 10) / 10
  const changed = s.stops.some((x, i) => x.was !== i + 1)
  const form = await dialogForm(`${name} · best order for ${fmtDay(date)}`, `
    <div class="stats" style="grid-template-columns:repeat(3,1fr)">${stat('Now', `${num(s.kmNow, 1)} km`)}${stat('Suggested', `${num(s.kmSuggested, 1)} km`)}${stat('Saves', `${num(saves, 1)} km`, '', saves > 0 ? 'hot' : '')}</div>
    <p class="muted">${s.hasStart ? 'Starts at the kitchen' : 'Starts at the first drop (set the kitchen location to start there)'}, goes to the nearest next drop, then tidies the order so the run doesn't cross itself.
      The scooter carries ${num(s.capacityKg)} kg a trip${s.trips.length > 1 ? `, so this route's ${num(s.totalKg)} kg goes in <b>${s.trips.length} trips</b> with a reload at the kitchen in between (counted in the km)` : ''}.
      Only drops with food this day and this day's shop deliveries are counted. Distances are straight-line estimates; roads add a bit.</p>
    ${changed ? '' : '<p><b>This route is already in the best order.</b></p>'}
    <div class="route-list">${s.stops.map((x, i) => `${s.trips.length > 1 && (i === 0 || s.stops[i - 1].trip !== x.trip) ? tripHead(x.trip, s.trips, i > 0) : ''}<div class="drop-row"><span class="ord">${i + 1}</span><div><b>${esc(x.name)}</b> ${x.kind === 'shop' ? '<span class="pill orange">Shop</span>' : ''}<div class="muted">${esc(x.area)}${x.kg ? ` · ${num(x.kg)} kg` : ''}${x.pin ? '' : ' · no map pin, kept at the end'}</div></div>
      <span class="pill ${x.was === i + 1 ? '' : 'orange'}">${x.was === i + 1 ? 'same' : `was ${x.was}`}</span></div>`).join('')}</div>`, { submit: changed ? 'Use this order' : '' })
  if (!form) return
  save(() => api(`/admin/community/routes/${routeId}/order`, { method: 'PUT', body: { date, keys: s.stops.map((x) => x.key) } }), 'Route order saved')
}

async function routeForm(runners, rt, drops = 0) {
  const v = await openForm(rt ? `Edit ${rt.name}` : 'New route', [
    { name: 'name', label: 'Route name', value: rt?.name ?? '', required: true },
    { name: 'runner', label: 'Usual runner', type: 'select', value: rt?.defaultRunnerId ?? '', options: [{ value: '', label: 'No usual runner' }, ...runners.map((u) => ({ value: u.id, label: u.name }))],
      help: 'They get this route every day unless you pick someone else on the packing page. Runners need a staff login with Community delivery ticked.' },
    ...(rt && !drops ? [{ name: 'delete', label: 'Delete this route', type: 'checkbox', value: false }] : []),
  ])
  if (!v) return
  if (v.delete) {
    if (ask(`Delete ${rt.name}?`)) save(() => api(`/admin/community/routes/${rt.id}`, { method: 'DELETE' }), 'Route deleted')
    return
  }
  save(() => api(rt ? `/admin/community/routes/${rt.id}` : '/admin/community/routes', { method: rt ? 'PATCH' : 'POST', body: { name: v.name, defaultRunnerId: v.runner || null } }))
}

// ---------------------------------------------------------------- import from the Google Sheet

const parseMoney = (s) => {
  const t = String(s ?? '').replace(/[₹,\s]/g, '').replace('−', '-')
  return t === '' || isNaN(Number(t)) ? null : Math.round(Number(t) * 100)
}
const MONTHS = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' }
/** "02-Dec-2026" or "2026-12-02" or "2/12/2026" → 2026-12-02 */
function parseDate(s) {
  s = String(s ?? '').trim()
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (m) return s
  m = /^(\d{1,2})[-\s/]([A-Za-z]{3})[A-Za-z]*[-\s/](\d{4})$/.exec(s)
  if (m && MONTHS[m[2].toLowerCase()]) return `${m[3]}-${MONTHS[m[2].toLowerCase()]}-${m[1].padStart(2, '0')}`
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s)
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  return null
}

function parseMonthTab(text) {
  const rows = parseTable(text)
  const h = rows.findIndex((r) => r[0]?.toLowerCase() === 'customer')
  if (h < 0) throw new Error('The month file needs the header row (Customer, Area, Contact, Item, Route, Package, 1-Dec …).')
  const head = rows[h].map((x) => x.toLowerCase())
  const col = (name) => head.indexOf(name)
  const dayCols = head.map((x, i) => (/^\d{1,2}-[a-z]{3}$/.test(x) ? i : -1)).filter((i) => i >= 0)
  const loc = head.findIndex((x) => x.startsWith('location'))
  return rows.slice(h + 1).filter((r) => r[0] && !/^(mon|tue|wed|thu|fri|sat|sun)$/i.test(r[dayCols[0]] ?? '')).map((r) => ({
    name: r[0], area: r[col('area')] ?? '', phone: (r[col('contact')] ?? '').replace(/[^0-9+]/g, ''), item: r[col('item')] ?? '', route: r[col('route')] ?? '',
    packing: r[col('package')] ?? '', notes: col('notes') >= 0 ? r[col('notes')] ?? '' : '', pricePaise: parseMoney(r[col('price')]) ?? 0, mapUrl: loc >= 0 && /^https?:\/\//.test(r[loc] ?? '') ? r[loc] : '',
    days: dayCols.map((i) => { const v = parseFloat(r[i]); return isNaN(v) ? null : v }),
  }))
}
function parseBalances(text) {
  return parseTable(text).filter((r) => r[0] && r[0].toLowerCase() !== 'customer' && parseMoney(r[1]) != null).map((r) => ({ name: r[0], amountPaise: parseMoney(r[1]) }))
}
function parseStaff(text) {
  const rows = parseTable(text)
  const h = rows.findIndex((r) => r.some((x) => x.trim().toLowerCase() === 'employee name'))
  if (h < 0) throw new Error('The staff file needs the header row (Employee Name, Role, Daily Rate, D1 … Monthly Salary).')
  const head = rows[h].map((x) => x.trim().toLowerCase())
  const at = (name) => head.indexOf(name)
  const dayCols = head.map((x, i) => (/^d\d{1,2}$/.test(x) ? i : -1)).filter((i) => i >= 0)
  return rows.slice(h + 1).filter((r) => (r[at('employee name')] ?? '').trim()).map((r) => ({
    name: r[at('employee name')].trim(), role: (r[at('role')] ?? '').trim(), salaryPaise: parseMoney(r[at('monthly salary')]) ?? 0,
    days: dayCols.map((i) => { const v = (r[i] ?? '').trim().toUpperCase(); return ['P', 'A', 'H'].includes(v) ? v : '' }),
  }))
}
function parsePayments(text) {
  return parseTable(text).filter((r) => parseDate(r[0]) && r[1] && parseMoney(r[2])).map((r) => ({
    paidOn: parseDate(r[0]), name: r[1], amountPaise: parseMoney(r[2]), method: r[3] || 'UPI', reference: r[4] || '', notes: r[5] || '',
  }))
}

async function importDialog() {
  const form = await dialogForm('Import from the Google Sheet', `
    <p class="muted">In the sheet, open a tab and use <b>File → Download → Comma-separated values (.csv)</b>. Add the files here. You can import again any time: spots are matched by name,
      the month's days are made to match the sheet, and payments already imported are skipped.</p>
    <label>Month<input type="month" name="month" value="${curMonth()}" required></label>
    <label>Month tab (e.g. "December 2026")<input type="file" name="monthFile" accept=".csv,.tsv,text/csv,text/plain"></label>
    <label>Balances Brought Forward tab<input type="file" name="balFile" accept=".csv,.tsv,text/csv,text/plain"></label>
    <label>Payment Log tab<input type="file" name="payFile" accept=".csv,.tsv,text/csv,text/plain"></label>
    <label>Staff Payroll tab (optional)<input type="file" name="staffFile" accept=".csv,.tsv,text/csv,text/plain"></label>
    <p class="muted">The first import guesses each spot's usual schedule (every day, some weekdays, or alternate days) from the last two weeks. Check a few spots under Schedule afterwards.</p>`, { submit: 'Import' })
  if (!form) return
  const read = async (name) => { const file = form.querySelector(`[name=${name}]`).files[0]; return file ? file.text() : '' }
  try {
    const [m, b, p, st] = await Promise.all([read('monthFile'), read('balFile'), read('payFile'), read('staffFile')])
    if (!m && !b && !p && !st) return toast('Add at least one file')
    const body = { month: val(form, 'month'), rows: m ? parseMonthTab(m) : [], balances: b ? parseBalances(b) : [], payments: p ? parsePayments(p) : [], staff: st ? parseStaff(st) : [] }
    const r = await api('/admin/community/import', { method: 'POST', body })
    await dialogForm('Import done', `<table class="rows">
      <tr><td>Feeding spots added</td><td class="num">${r.spotsAdded}</td></tr><tr><td>Feeding spots updated</td><td class="num">${r.spotsUpdated}</td></tr>
      <tr><td>Schedules worked out</td><td class="num">${r.schedules}</td></tr><tr><td>Days that differ from the schedule</td><td class="num">${r.dayChanges}</td></tr>
      <tr><td>New routes</td><td class="num">${r.routes}</td></tr><tr><td>Balances brought forward</td><td class="num">${r.balances}</td></tr>
      <tr><td>Payments added</td><td class="num">${r.payments}</td></tr><tr><td>Payments already there (skipped)</td><td class="num">${r.skippedPayments}</td></tr>
      ${r.staff ? `<tr><td>Staff</td><td class="num">${r.staff}</td></tr><tr><td>Absent or half days</td><td class="num">${r.absences}</td></tr>` : ''}</table>
      ${r.unknown.length ? `<div class="callout warn">${icon('alert')}<div>No customer called ${esc(r.unknown.join(', '))}. Fix the name in the sheet or add the customer, then import again.</div></div>` : ''}`, { submit: 'OK' })
    refresh()
  } catch (err) { toast(err.message) }
}

