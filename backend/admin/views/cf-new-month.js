// Getting next month ready: every spot's usual schedule carries into next month by itself; this page
// lists only the customers whose month ended differently (day-by-day changes don't carry over) and
// suggests a schedule from the 1st for each, with one button to accept them all.
import { api, esc, icon, pageHead, plural, save, stat, toast, view } from '../lib.js'
import { bindRules, dialogForm, kg, monthLabel, num, readRules, ruleRow } from './cf-lib.js'

const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const short = (m) => monthLabel(m).split(' ')[0]

const week = (vals, cmp) => `<div class="wkh" aria-hidden="true">${WEEK.map((d) => `<span>${d}</span>`).join('')}</div>
  <div class="wk7">${vals.map((v, i) => `<span class="${v ? 'on' : 'z'} ${cmp && cmp[i] !== v ? 'diff' : ''}" aria-label="${WEEK[i]} ${v} kg">${v ? num(v) : '·'}</span>`).join('')}</div>`

export async function cfNewMonth() {
  const c = await api('/admin/community/new-month')
  const m = short(c.month)
  const p = short(c.prevMonth)
  const fixable = c.look.filter((x) => x.suggestion)
  const sameChips = c.same.map((x) => `<span>${icon('check')} ${esc(x.name)} <i>${esc(x.kept ? 'kept as planned' : x.planText)}</i></span>`)
  view().innerHTML = `${pageHead(`Get ${m} ready`, `Everyone's usual pattern carries into ${esc(m)} by itself. Only customers whose ${esc(p)} ended differently need a look.`,
    fixable.length ? `<button class="primary" id="accept-all">${icon('check')} Accept all ${plural(fixable.length, 'suggestion')}</button>` : '')}
    ${c.readyAt && !c.look.length ? `<div class="callout">${icon('check')}<div><b>${esc(m)} is ready.</b> Kitchen, packing and routes use it from 1 ${esc(m.slice(0, 3))}. Day changes still go on the Calendar.</div></div>` : ''}
    <div class="stats four">
      ${stat(`${m} planned`, kg(c.plannedKg))}
      ${stat(`Customers in ${m}`, String(c.customers))}
      ${stat(`Same as ${p}`, String(c.same.length), 'nothing to do')}
      ${stat('Need a look', String(c.look.length), c.look.length ? `ended differently in ${esc(p)}` : 'all done', c.look.length ? 'hot' : '')}
    </div>
    ${c.look.length ? `<div class="card"><div class="card-head"><h2>Need a look (${c.look.length})</h2><span class="muted nm-legend">Last week of ${esc(p)} · first week of ${esc(m)} as planned now</span></div>
      ${c.look.map((x) => `<div class="nl" data-spot="${esc(x.spotId)}"><div><h4>${esc(x.name)}</h4><small>${esc(x.meta)}</small>
          <span class="pill warn why">${esc(x.reason)}</span>${x.irregular ? '<span class="pill why">Many one-off days: check it</span>' : ''}</div>
        <div><div class="lbl">${esc(p)} now</div>${week(x.nowWeek)}</div>
        <div><div class="lbl">${esc(m)} plan</div>${week(x.planWeek, x.nowWeek)}</div>
        <div class="sugg"><b>${icon('check')} ${esc(x.suggestion ? x.suggestion.text : 'No clear pattern')}</b>
          <div class="btns">${x.suggestion ? `<button class="small primary" data-use="${esc(x.spotId)}">Use this</button>` : ''}
          <button class="small ghost" data-edit="${esc(x.spotId)}">Edit</button>
          <button class="small ghost" data-keep="${esc(x.spotId)}">Keep ${esc(x.planText === 'Nothing' ? `${m} empty` : x.planText)}</button></div></div></div>`).join('')}
    </div>` : ''}
    <div class="card"><div class="card-head"><h2>Same as ${esc(p)} (${c.same.length})</h2>${sameChips.length > 18 ? '<button class="small ghost" id="show-same">Show all</button>' : ''}</div>
      ${sameChips.length ? `<div class="ok-list" id="same-list">${sameChips.slice(0, 18).join('')}${sameChips.length > 18 ? `<span><i>+ ${sameChips.length - 18} more</i></span>` : ''}</div>` : '<p class="muted">None yet.</p>'}</div>
    <div class="card"><div class="card-head"><h2>No food at the end of ${esc(p)} (${c.none.length})</h2></div>
      <p class="muted" style="margin:0">${c.none.length ? `${esc(c.none.map((x) => x.name).join(', '))}. They stay off in ${esc(m)}: set a schedule under Customers if one comes back.` : 'None.'}${c.switchedOff ? ` ${plural(c.switchedOff, 'switched-off spot')} left out.` : ''}</p></div>
    <div class="done-bar"><div><b>${c.look.length ? `Once the ${plural(c.look.length, 'customer')} ${c.look.length === 1 ? 'is' : 'are'} done, ${esc(m)} is ready` : `${esc(m)} looks right`}</b>
      <p>Kitchen, packing and routes use it from 1 ${esc(m.slice(0, 3))}. Day changes still go on the Calendar as usual. The sheet import (Customers page) still works too.</p></div>
      <button class="primary" id="ready" ${c.look.length ? 'disabled' : ''}>${c.readyAt && !c.look.length ? 'Ready ✓' : `Mark ${esc(m)} ready`}</button></div>`

  const apply = (ids, msg) => save(() => api(`/admin/community/new-month/${c.month}/apply`, { method: 'POST', body: { spotIds: ids } }), msg)
  document.getElementById('accept-all')?.addEventListener('click', () => apply(fixable.map((x) => x.spotId), `${plural(fixable.length, 'customer')} set for ${m}`))
  document.getElementById('show-same')?.addEventListener('click', () => { document.getElementById('same-list').innerHTML = sameChips.join('') })
  document.getElementById('ready').onclick = () => save(() => api(`/admin/community/new-month/${c.month}/ready`, { method: 'POST' }), `${m} is ready`)
  view().querySelectorAll('[data-use]').forEach((b) => (b.onclick = () => apply([b.dataset.use], 'Schedule saved')))
  view().querySelectorAll('[data-keep]').forEach((b) => (b.onclick = () => save(() => api(`/admin/community/new-month/${c.month}/keep`, { method: 'POST', body: { spotId: b.dataset.keep } }), 'Kept as planned')))
  view().querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => editForm(c, c.look.find((x) => x.spotId === b.dataset.edit))))
}

/** Set the schedule from the 1st by hand, starting from the suggestion. */
async function editForm(c, x) {
  const start = c.start
  const rules = x.suggestion?.rules?.length ? x.suggestion.rules.map((r) => ({ kind: r.kind, kg: r.kg, days: r.days, everyN: r.every_n, anchorDate: r.anchor_date })) : [undefined]
  const form = await dialogForm(`${x.name} · from 1 ${short(c.month).slice(0, 3)}`, `
    <p class="muted">${esc(x.meta)}. Now planned: ${esc(x.planText)}.</p>
    <div class="rules">${rules.map((r, i) => ruleRow(r, i)).join('')}</div>
    <button type="button" class="small ghost" data-add-rule>${icon('plus')} Add another part</button>
    <label class="check"><input type="checkbox" name="stop"> <span>No food from the 1st</span></label>`, { submit: 'Save schedule', bind: (f) => bindRules(f, start) })
  if (!form) return
  const stop = form.querySelector('[name=stop]').checked
  const body = stop ? [] : readRules(form).filter((r) => r.kg > 0)
  if (!stop && !body.length) return toast('Enter the kg, or tick No food')
  await save(() => api(`/admin/community/spots/${x.spotId}/schedule`, { method: 'PUT', body: { startDate: start, rules: body } }), 'Schedule saved')
}
