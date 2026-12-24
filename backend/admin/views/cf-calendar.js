// Community food calendar: kg per feeding spot per day for a month. Tap a day to change it
// (short-notice calls), or change a range of days for one or more spots at once.
import { api, esc, fmtDay, fmtTime, icon, pageHead, plural, refresh, stat, toast, todayIST, view } from '../lib.js'
import { WD, addMonths, bindMonthPicker, curMonth, dayNum, dialogForm, kg, monthLabel, monthPicker, num, val, weekdayOf } from './cf-lib.js'

let month = ''
let search = ''
let routeF = ''
let itemF = ''
let hideEmpty = true

export async function cfCalendar() {
  month ||= curMonth()
  const c = await api(`/admin/community/calendar?month=${month}`)
  const today = todayIST()
  const ti = c.dates.indexOf(today)
  const tomorrow = c.dates.indexOf(addDay(today))
  const routes = [...new Set(c.rows.map((r) => r.route).filter(Boolean))]
  const items = [...new Set(c.rows.map((r) => r.item))]
  // The grid is redrawn on its own when searching or filtering, so the search box (and the phone keyboard) stays put.
  const gridHtml = () => {
    const q = search.trim().toLowerCase()
    const rows = c.rows.filter((r) => (!q || `${r.name} ${r.area} ${r.account}`.toLowerCase().includes(q)) && (!routeF || r.route === routeF) && (!itemF || r.item === itemF) && (!hideEmpty || r.kg > 0))
    const head = `<th class="name">Customer</th>${c.dates.map((d, i) => `<th class="${i === ti ? 'today' : ''}">${dayNum(d)}<span class="wk">${WD[weekdayOf(d)]}</span></th>`).join('')}<th>Kg</th><th>Days</th>`
    const body = rows.map((r) => `<tr><td class="name"><b>${esc(r.name)}</b><small>${esc([r.item, r.route, r.area].filter(Boolean).join(' · '))}</small></td>
      ${r.days.map((x, i) => `<td class="${[i === ti ? 'today' : '', x.o ? 'ov' : '', !x.kg ? 'zero' : '', c.closed ? 'closed' : ''].join(' ')}"><button type="button" data-cell="${esc(r.spotId)}|${i}" aria-label="${esc(r.name)} ${esc(c.dates[i])}: ${x.kg} kg">${x.kg ? num(x.kg) : '·'}</button></td>`).join('')}
      <td class="tot">${num(r.kg)}</td><td>${r.deliveries}</td></tr>`).join('')
    const foot = `<td class="name">All customers (${rows.length})</td>${c.dates.map((_, i) => `<td class="${i === ti ? 'today' : ''}">${num(rows.reduce((n, r) => n + r.days[i].kg, 0), 1)}</td>`).join('')}<td>${num(rows.reduce((n, r) => n + r.kg, 0), 1)}</td><td></td>`
    return `<table class="calgrid"><thead><tr>${head}</tr></thead><tbody>${body}</tbody><tfoot><tr>${foot}</tr></tfoot></table>`
  }
  const soFar = ti >= 0 ? c.dayTotals.slice(0, ti + 1).reduce((n, v) => n + v, 0) : c.dates[0] < today ? c.totalKg : 0
  view().innerHTML = `${pageHead('Calendar', 'Kg per feeding spot per day. Tap a day to change it. Orange days are changed from the usual schedule.', `<button class="primary" id="change">${icon('calendar')} Change days</button>`)}
    ${monthPicker('cmonth', month)}
    ${c.newMonth?.look ? `<div class="callout warn">${icon('alert')}<div><b>${esc(monthLabel(c.newMonth.month).split(' ')[0])} fills in from everyone's usual pattern.</b><br>${plural(c.newMonth.look, 'customer')} ended ${esc(monthLabel(addMonths(c.newMonth.month, -1)).split(' ')[0])} differently, so ${esc(monthLabel(c.newMonth.month).split(' ')[0])} may be wrong for them.</div><a class="btn small primary act" href="#/cf-new-month">Get ${esc(monthLabel(c.newMonth.month).split(' ')[0])} ready</a></div>` : ''}
    ${c.closed ? `<div class="callout">${icon('alert')}<div>${esc(monthLabel(month))} is closed, so its days can't change. Reopen it under Bills &amp; payments.</div></div>` : ''}
    <div class="stats">
      ${stat('Booked this month', kg(c.totalKg), c.byItem.map((x) => `${esc(x.item)} ${num(x.kg, 0)}`).join(' · '))}
      ${stat('Delivered so far', kg(soFar), ti >= 0 ? `${ti + 1} of ${c.dates.length} days` : '')}
      ${tomorrow >= 0 ? stat(`Tomorrow, ${fmtDay(c.dates[tomorrow])}`, kg(c.dayTotals[tomorrow]), plural(c.rows.filter((r) => r.days[tomorrow].kg > 0).length, 'drop'), 'hot') : stat('Average a day', kg(c.totalKg / c.dates.length))}
      ${stat('Changes logged', String(c.changes.length), c.changes[0] ? `last: ${esc(c.changes[0].spot)}, ${esc(fmtTime(c.changes[0].at))}` : '')}
    </div>
    <div class="toolbar"><input id="q" aria-label="Search customer or area" placeholder="Search customer or area" value="${esc(search)}">
      <select id="rf" aria-label="Route"><option value="">All routes</option>${routes.map((r) => `<option ${r === routeF ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select>
      <select id="itf" aria-label="Item"><option value="">All items</option>${items.map((r) => `<option ${r === itemF ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select>
      <label class="check"><input type="checkbox" id="he" ${hideEmpty ? 'checked' : ''}> Hide inactive (no orders this month)</label></div>
    <div class="card cf-scroll" id="cgrid" style="padding:0">${gridHtml()}</div>
    <div class="card" style="margin-top:14px"><h2>Recent changes</h2>
      ${c.changes.length ? `<table class="rows">${c.changes.slice(0, 15).map((x) => `<tr><td><b>${esc(x.spot)}</b> ${x.late ? '<span class="pill warn">After lock</span>' : ''}<div class="muted">${esc(fmtDay(x.from))}${x.to && x.to !== x.from ? ` to ${esc(fmtDay(x.to))}` : x.to ? '' : ' onwards'} · ${esc(x.summary)}</div></td><td class="num muted">${esc(fmtTime(x.at))}${x.by ? `<br>${esc(x.by)}` : ''}</td></tr>`).join('')}</table>` : '<p class="muted">No changes yet.</p>'}</div>`
  bindMonthPicker('cmonth', month, (m) => { month = m; refresh() })
  const q$ = document.getElementById('q')
  const grid$ = document.getElementById('cgrid')
  const redraw = () => { grid$.innerHTML = gridHtml() }
  q$.oninput = () => { search = q$.value; redraw() }
  document.getElementById('rf').onchange = (e) => { routeF = e.target.value; redraw() }
  document.getElementById('itf').onchange = (e) => { itemF = e.target.value; redraw() }
  document.getElementById('he').onchange = (e) => { hideEmpty = e.target.checked; redraw() }
  document.getElementById('change').onclick = () => changeDays(c, null, today >= c.dates[0] && today <= c.dates[c.dates.length - 1] ? addDay(today) : c.dates[0])
  grid$.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cell]')
    if (!b || c.closed) return
    const [spotId, i] = b.dataset.cell.split('|')
    changeDays(c, c.rows.find((r) => r.spotId === spotId), c.dates[Number(i)])
  })
  // Keep today in view on phones.
  if (ti > 3) { const sc = view().querySelector('.cf-scroll'); const th = sc.querySelectorAll('thead th')[ti + 1]; if (th) sc.scrollLeft = th.offsetLeft - 180 }
}

function addDay(d) {
  const x = new Date(`${d}T00:00:00Z`)
  x.setUTCDate(x.getUTCDate() + 1)
  return x.toISOString().slice(0, 10)
}

async function changeDays(c, row, date) {
  const i = c.dates.indexOf(date)
  const current = row && i >= 0 ? row.days[i] : null
  const spots = c.rows.filter((r) => r.isActive || r === row)
  const form = await dialogForm(row ? `${row.name} · ${fmtDay(date)}` : 'Change days', `
    ${row ? `<p class="muted">${esc(row.item)} · ${esc(row.route || 'No route')}. Usual for this day: ${current?.o ? 'changed' : `${num(current?.kg ?? 0)} kg`}.</p><input type="hidden" name="spots" value="${esc(row.spotId)}">`
      : `<label>Feeding spot<select name="spots">${spots.map((r) => `<option value="${esc(r.spotId)}">${esc(r.name)} · ${esc(r.item)} · ${esc(r.area)}</option>`).join('')}</select></label>`}
    <div class="row-2"><label>From<input type="date" name="from" value="${esc(date)}" required></label><label>To<input type="date" name="to" value="${esc(date)}" required></label></div>
    <div class="chips" id="mode"><button type="button" class="chip on" data-mode="kg">Set kg</button><button type="button" class="chip" data-mode="skip">Skip (0 kg)</button><button type="button" class="chip" data-mode="reset">Back to usual schedule</button></div>
    <input type="hidden" name="mode" value="kg">
    <label id="kgwrap">Kg a day<input name="kg" type="number" step="0.01" min="0" inputmode="decimal" value="${current ? esc(current.kg) : ''}"></label>
    <label>Note (optional)<input name="note" maxlength="100" placeholder="e.g. called in the morning"></label>
    <p class="muted">To change the usual schedule from a date onwards (new kg every day, different weekdays), open the customer under Customers → Schedule.</p>`, {
    submit: 'Save change',
    bind: (f) => f.querySelector('#mode').addEventListener('click', (e) => {
      const b = e.target.closest('[data-mode]')
      if (!b) return
      f.querySelectorAll('#mode .chip').forEach((x) => x.classList.toggle('on', x === b))
      f.querySelector('[name=mode]').value = b.dataset.mode
      f.querySelector('#kgwrap').hidden = b.dataset.mode !== 'kg'
    }),
  })
  if (!form) return
  const mode = val(form, 'mode')
  const body = { spotIds: [val(form, 'spots')], from: val(form, 'from'), to: val(form, 'to'), note: val(form, 'note'), kg: mode === 'reset' ? null : mode === 'skip' ? 0 : Number(val(form, 'kg')) }
  if (mode === 'kg' && val(form, 'kg') === '') return toast('Enter the kg')
  try {
    await api('/admin/community/calendar', { method: 'PUT', body })
    toast('Saved')
    refresh()
  } catch (err) { toast(err.message) }
}
