// Shared bits for the Community food pages (views/cf-*.js).
import { $, addDays, esc, icon, todayIST } from '../lib.js'

export const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const curMonth = () => todayIST().slice(0, 7)
export function addMonths(m, n) {
  const [y, mo] = m.split('-').map(Number)
  return new Date(Date.UTC(y, mo - 1 + n, 1)).toISOString().slice(0, 7)
}
export const monthLabel = (m) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })
export const shortMonth = (m) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'short', timeZone: 'UTC' })
export const dayNum = (d) => Number(d.slice(8))
export const weekdayOf = (d) => new Date(`${d}T00:00:00Z`).getUTCDay()

/** 13420.5 → "13,420.5 kg" */
export const kg = (n) => `${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })} kg`
export const num = (n, d = 2) => Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: d })
export const qty = (q, unit) => {
  // Small batches (Veg Bowl) need grams and teaspoons: 0.027 kg of ghee must not read as 0.03 kg.
  const small = q > 0 && q < 1 && { kg: ['g', 1000], L: ['ml', 1000], tbsp: ['tsp', 3] }[unit]
  if (small) return `${num(q * small[1], unit === 'tbsp' ? 1 : 0)} ${small[0]}`
  return `${num(q, unit === 'tbsp' ? 1 : 2)} ${unit}`
}
/** Rupees with paise (community bills keep their paise). */
export const money = (paise) => `${paise < 0 ? '−' : ''}₹${(Math.abs(Number(paise || 0)) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
export const moneyShort = (paise) => `₹${Math.round(Number(paise || 0) / 100).toLocaleString('en-IN')}`
export const toPaise = (v) => Math.round(parseFloat(String(v ?? '').replace(/[₹,\s]/g, '').replace('−', '-')) * 100) || 0

/** ‹ December 2026 › */
export function monthPicker(id, m) {
  return `<div class="date-picker" id="${id}"><button class="icon-btn" data-step="-1" aria-label="Previous month">${icon('left')}</button>
    <label class="date-label"><span>${m === curMonth() ? '<b>This month</b> · ' : ''}${esc(monthLabel(m))}</span><input type="month" value="${m}" aria-label="Pick a month"></label>
    <button class="icon-btn" data-step="1" aria-label="Next month">${icon('right')}</button></div>`
}
export function bindMonthPicker(id, m, onChange) {
  const root = $(`#${id}`)
  root.querySelectorAll('[data-step]').forEach((b) => (b.onclick = () => onChange(addMonths(m, Number(b.dataset.step)))))
  root.querySelector('input').onchange = (e) => e.target.value && onChange(e.target.value)
}

/**
 * A dialog with free-form contents. bind(form) wires up the inside; resolves with the form
 * (read its fields after it closes) or null when cancelled.
 */
export function dialogForm(title, body, { submit = 'Save', wide = false, bind } = {}) {
  const dialog = $('#dialog')
  const form = $('#dialog-form')
  dialog.classList.toggle('wide', wide)
  form.innerHTML = `<div class="dialog-head"><h3>${esc(title)}</h3><button value="cancel" class="icon-btn" formnovalidate aria-label="Close">${icon('x')}</button></div>
    <div class="dialog-body">${body}</div><p class="error" id="dialog-error"></p>
    ${submit ? `<div class="dialog-actions"><button value="cancel" class="ghost" formnovalidate>Cancel</button><button value="ok">${esc(submit)}</button></div>` : ''}`
  bind?.(form)
  dialog.showModal()
  return new Promise((resolve) => {
    dialog.addEventListener('close', function onClose() {
      dialog.removeEventListener('close', onClose)
      dialog.classList.remove('wide')
      resolve(dialog.returnValue === 'ok' ? form : null)
    })
  })
}
export const val = (form, name) => form.querySelector(`[name="${name}"]`)?.value ?? ''

/** Schedule rule editor rows: every day / weekdays / every n days / days of the month. */
export function ruleRow(r = { kind: 'DAILY', kg: '', days: [], everyN: 2 }, i = 0) {
  const kinds = [['DAILY', 'Every day'], ['WEEKDAYS', 'Chosen weekdays'], ['EVERY_N', 'Every few days'], ['MONTH_DAYS', 'Days of the month']]
  return `<div class="rule" data-rule="${i}">
    <div class="row-2"><label>Repeats<select data-k="kind">${kinds.map(([v, l]) => `<option value="${v}" ${r.kind === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label>Kg each time<input data-k="kg" type="number" step="0.01" min="0" inputmode="decimal" value="${esc(r.kg)}" required></label></div>
    <div class="weekdays" data-show="WEEKDAYS">${WD.map((w, d) => `<label class="chip-check"><input type="checkbox" data-k="wd" value="${d}" ${r.kind === 'WEEKDAYS' && r.days.includes(d) ? 'checked' : ''}><span>${w}</span></label>`).join('')}</div>
    <div class="row-2" data-show="EVERY_N"><label>Every how many days<input data-k="everyN" type="number" min="1" max="31" value="${esc(r.everyN || 2)}"></label>
      <label>Counting from<input data-k="anchor" type="date" value="${esc(r.anchorDate || '')}"></label></div>
    <label data-show="MONTH_DAYS">Days of the month<input data-k="mdays" placeholder="e.g. 1, 15" value="${r.kind === 'MONTH_DAYS' ? esc(r.days.join(', ')) : ''}"></label>
    ${i ? '<button type="button" class="small ghost" data-drop-rule>Remove this part</button>' : ''}</div>`
}
export function bindRules(form, start) {
  const list = form.querySelector('.rules')
  const sync = () => list.querySelectorAll('.rule').forEach((el) => {
    const k = el.querySelector('[data-k=kind]').value
    el.querySelectorAll('[data-show]').forEach((x) => (x.hidden = x.dataset.show !== k))
  })
  list.addEventListener('change', sync)
  list.addEventListener('click', (e) => { if (e.target.closest('[data-drop-rule]')) { e.target.closest('.rule').remove() } })
  form.querySelector('[data-add-rule]')?.addEventListener('click', () => {
    list.insertAdjacentHTML('beforeend', ruleRow({ kind: 'EVERY_N', kg: '', days: [], everyN: 2, anchorDate: addDays(start, 1) }, list.children.length))
    sync()
  })
  sync()
}
export function readRules(form) {
  return [...form.querySelectorAll('.rule')].map((el) => {
    const get = (k) => el.querySelector(`[data-k=${k}]`)
    const kind = get('kind').value
    return {
      kind,
      kg: Number(get('kg').value || 0),
      days: kind === 'WEEKDAYS' ? [...el.querySelectorAll('[data-k=wd]:checked')].map((c) => Number(c.value))
        : kind === 'MONTH_DAYS' ? get('mdays').value.split(/[^0-9]+/).filter(Boolean).map(Number) : [],
      everyN: Number(get('everyN').value || 1),
      anchorDate: kind === 'EVERY_N' && get('anchor').value ? get('anchor').value : null,
    }
  })
}

/** Simple CSV / tab-separated parser (quotes, commas inside quotes, new lines inside quotes). */
export function parseTable(text) {
  const sep = text.split('\n', 1)[0].includes('\t') ? '\t' : ','
  const rows = []
  let row = [], cell = '', q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++ } else if (c === '"') q = false
      else cell += c
    } else if (c === '"') q = true
    else if (c === sep) { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''
    } else cell += c
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows.map((r) => r.map((x) => x.trim()))
}
