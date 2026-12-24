// Accounts → Dashboard and Month by month: the whole business (community food + website shop) for one
// financial year, and the form where the owner corrects a month's totals per category.
import { $, $$, api, empty, esc, icon, rankBars, refresh, rupees, rupeesShort, stat, toPaise, view } from '../lib.js'
import { openDialog, rupeeInput } from './books-lib.js'
import { monthLabel, num, shortMonth } from './cf-lib.js'

let fy = null

const whole = (paise) => rupees(Math.round(paise / 100) * 100)
const signed = (paise, f = whole) => `${paise < 0 ? '−' : ''}${f(Math.abs(paise))}`
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null)
const fyLabel = (y) => `${y}-${String(y + 1).slice(2)}`
/** "+5.2% vs Oct", in green when it's good news and red when it isn't. */
function change(now, before, month, upIsGood = true) {
  const p = before > 0 && now != null ? pct(now - before, before) : null
  if (p == null) return ''
  return `<span class="${p === 0 ? '' : p > 0 === upIsGood ? 'up' : 'down'}">${p > 0 ? '+' : p < 0 ? '−' : ''}${Math.abs(p)}%</span> vs ${esc(shortMonth(month))}`
}
const yearChips = (d) => (d.years.length > 1 ? `<div class="chips">${d.years.map((y) => `<button class="chip ${y === d.fy ? 'on' : ''}" data-fy="${y}">${fyLabel(y)}</button>`).join('')}</div>` : '')
const load = () => api(`/admin/accounts/year${fy ? `?fy=${fy}` : ''}`)
const bindYears = () => $$('[data-fy]').forEach((b) => (b.onclick = () => { fy = Number(b.dataset.fy); refresh() }))

/** Round axis top and steps for a chart whose values go from min (0 or below) to max. */
function axis(min, max) {
  const raw = Math.max(1, max - min) / 5
  const p = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((n) => n * p).find((n) => n >= raw)
  const lo = Math.floor(min / step) * step
  const hi = Math.max(step, Math.ceil(max / step) * step)
  return { lo, hi, ticks: Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, i) => hi - i * step) }
}

/**
 * Columns per month. series: [{ name, cls }]; rows: [{ label, values, faded, title, cap }]. Values may be
 * below zero (profit). cap: the number shown above or below the column.
 */
function columns(rows, series, { format = rupeesShort, label }) {
  const all = rows.flatMap((r) => r.values)
  const a = axis(Math.min(0, ...all), Math.max(0, ...all))
  const y = (v) => ((a.hi - v) / (a.hi - a.lo)) * 100
  return `${series.length > 1 ? `<div class="legend biz-legend">${series.map((s) => `<span><i class="${s.cls}"></i>${esc(s.name)}</span>`).join('')}</div>` : ''}
    <div class="biz-chart" role="img" aria-label="${esc(label)}">
      <div class="biz-ticks">${a.ticks.map((t) => `<span style="top:${y(t)}%">${t < 0 ? '−' : ''}${format(Math.abs(t))}</span>`).join('')}</div>
      <div class="biz-plot">${a.ticks.map((t) => `<hr class="${t === 0 ? 'zero' : ''}" style="top:${y(t)}%">`).join('')}
        ${rows.map((r) => `<div class="biz-col ${r.faded ? 'faded' : ''}" tabindex="0">${r.values.map((v, i) => {
          const cls = series[i].cls === 'c-profit' ? (v < 0 ? 'c-loss' : 'c-profit') : series[i].cls
          return `<div class="biz-slot"><div class="biz-bar ${cls} ${v < 0 ? 'neg' : ''}" style="top:${y(Math.max(v, 0))}%;height:${Math.abs(y(0) - y(v))}%"></div>${r.cap ? `<b class="biz-cap ${v < 0 ? 'neg' : ''}" style="top:${y(v)}%">${r.cap}</b>` : ''}</div>`
        }).join('')}<div class="biz-tip">${r.title}</div></div>`).join('')}</div>
      <div class="biz-x">${rows.map((r) => `<span>${esc(r.label)}</span>`).join('')}</div>
    </div>`
}
const tip = (title, lines) => `<b>${esc(title)}</b>${lines.map(([l, v]) => `<span>${esc(l)} <b>${v}</b></span>`).join('')}`

// ---- Dashboard ----

export async function businessTab(head) {
  const d = await load()
  const withFigures = d.months.filter((m) => m.hasFigures)
  const done = withFigures.filter((m) => !m.current)
  const now = withFigures.find((m) => m.current)
  const top = `${head}${yearChips(d)}`
  if (!withFigures.length) {
    view().innerHTML = `${top}${empty('No figures for this year yet. Add a month under Month by month.', 'chart')}`
    return bindYears()
  }
  const sum = (f) => done.reduce((n, m) => n + f(m), 0)
  const sales = sum((m) => m.sales.total)
  const spent = sum((m) => m.spent)
  const profit = sales - spent
  const last = done.at(-1)
  const prev = done.at(-2)
  const span = done.length ? (done.length === 1 ? monthLabel(last.month) : `${shortMonth(done[0].month)} to ${shortMonth(last.month)}`) : ''
  const owed = [...done].reverse().find((m) => m.outstanding != null)
  // A finished month without food or staff costs almost always means they haven't been added yet.
  const missing = done.filter((m) => m.sales.total > 0 && ['Ingredients', 'Staff'].some((c) => !m.expenses.find((e) => e.category === c)?.amount))
  const cats = d.categories.map((c) => ({ c, v: sum((m) => m.expenses.find((e) => e.category === c)?.amount ?? 0) })).filter((x) => x.v).sort((a, b) => b.v - a.v)

  view().innerHTML = `${top}
    ${missing.length ? `<div class="callout warn">${icon('alert')}<div>${esc(missing.map((m) => monthLabel(m.month)).join(', '))}: no ${missing.some((m) => !m.expenses.find((e) => e.category === 'Ingredients')?.amount) ? 'ingredient' : 'staff'} cost yet, so the profit looks better than it is. Add it under <b>Month by month</b>.</div></div>` : ''}
    ${done.length ? `<div class="section-title"><h2>${fyLabel(d.fy)} so far</h2><span class="muted">${esc(span)}, finished months only</span></div>
    <div class="stats">
      ${stat(profit < 0 ? 'Loss' : 'Profit', signed(profit), sales ? `${signed(pct(profit, sales) * 100, (v) => `${v / 100}%`)} of sales` : '', 'hot')}
      ${stat('Sales', whole(sales), `${whole(sales / done.length)} a month`)}
      ${stat('Expenses', whole(spent), `${whole(spent / done.length)} a month`)}
      ${owed ? stat('Still to collect', whole(owed.outstanding), `from customers, end of ${esc(shortMonth(owed.month))}`) : stat('Food made', `${num(sum((m) => m.kg ?? 0), 0)} kg`)}
    </div>
    <div class="section-title"><h2>${esc(monthLabel(last.month))}</h2>${prev ? `<span class="muted">compared with ${esc(monthLabel(prev.month))}</span>` : ''}</div>
    <div class="stats">
      ${stat('Sales', whole(last.sales.total), change(last.sales.total, prev?.sales.total, prev?.month))}
      ${stat('Expenses', whole(last.spent), change(last.spent, prev?.spent, prev?.month, false))}
      ${last.kg ? stat('Food made', `${num(last.kg, 0)} kg`, change(last.kg, prev?.kg, prev?.month)) : ''}
      ${last.spots ? stat('Feeding spots', num(last.spots, 0), change(last.spots, prev?.spots, prev?.month)) : ''}
    </div>` : ''}
    <div class="grid-2">
      <div class="card"><h2>Sales and expenses</h2>${columns(
        withFigures.map((m) => ({
          label: shortMonth(m.month), faded: m.current, values: [m.sales.total, m.spent],
          title: tip(monthLabel(m.month) + (m.current ? ' so far' : ''), [['Sales', whole(m.sales.total)], ['Expenses', whole(m.spent)]]),
        })),
        [{ name: 'Sales', cls: 'c-sales' }, { name: 'Expenses', cls: 'c-spent' }],
        { label: 'Sales and expenses for each month' },
      )}</div>
      ${done.length ? `<div class="card"><h2>Profit or loss</h2>${columns(
        done.map((m) => ({
          label: shortMonth(m.month), values: [m.profit], cap: signed(m.profit, rupeesShort),
          title: tip(monthLabel(m.month), [[m.profit < 0 ? 'Loss' : 'Profit', whole(Math.abs(m.profit))]]),
        })),
        [{ name: 'Profit', cls: 'c-profit' }],
        { label: 'Profit or loss for each finished month' },
      )}</div>` : ''}
      ${withFigures.some((m) => m.kg) ? `<div class="card"><h2>Food made, kg</h2>${columns(
        withFigures.map((m) => ({
          label: shortMonth(m.month), faded: m.current, values: [m.kg ?? 0], cap: num((m.kg ?? 0) / 1000, 1) + 't',
          title: tip(monthLabel(m.month), [['Food', `${num(m.kg, 0)} kg`], ['Feeding spots', num(m.spots, 0)]]),
        })),
        [{ name: 'Kg', cls: 'c-sales' }],
        { format: (v) => (v >= 1000 ? `${num(v / 1000, 1)}t` : num(v, 0)), label: 'Kg of food made each month' },
      )}</div>` : ''}
      ${done.some((m) => m.kg) ? `<div class="card"><h2>What each kg brings in and costs</h2>${columns(
        done.filter((m) => m.kg).map((m) => ({
          label: shortMonth(m.month), values: [m.sales.total / m.kg, m.spent / m.kg],
          title: tip(monthLabel(m.month), [['Sales a kg', rupees(Math.round(m.sales.total / m.kg))], ['Expenses a kg', rupees(Math.round(m.spent / m.kg))]]),
        })),
        [{ name: 'Sales a kg', cls: 'c-sales' }, { name: 'Expenses a kg', cls: 'c-spent' }],
        { format: whole, label: 'Sales and expenses for each kg, by month' },
      )}</div>` : ''}
    </div>
    ${cats.length ? `<div class="card biz-cats"><h2>Where the money went</h2>${rankBars(cats.map((x) => ({ label: x.c, value: x.v, note: `${pct(x.v, spent)}% of expenses` })), whole)}</div>` : ''}
    ${now ? `<p class="muted">${esc(monthLabel(now.month))} is not finished, so its bars are lighter and it is left out of the totals and the profit. Its sales count every community delivery booked for the month.</p>` : ''}`
  bindYears()
}

// ---- Month by month ----

export async function monthsTab(head) {
  const d = await load()
  const months = d.months
  const done = months.filter((m) => !m.current)
  const total = (f) => done.reduce((n, m) => n + (f(m) ?? 0), 0)
  const cell = (v, own, f = whole) => `<td class="num${own ? ' own' : ''}">${v ? (v < 0 ? signed(v, f) : f(v)) : '<span class="muted">–</span>'}</td>`
  const row = (label, f, { own = () => false, cls = '', fmt = whole, sum = true } = {}) =>
    `<tr class="${cls}"><th scope="row">${esc(label)}</th>${months.map((m) => cell(f(m), own(m), fmt)).join('')}${sum ? cell(total(f), false, fmt) : '<td></td>'}</tr>`
  const cats = d.categories.filter((c) => months.some((m) => m.expenses.find((e) => e.category === c).amount))
  const exp = (m, c) => m.expenses.find((e) => e.category === c)
  const kgText = (v) => num(v, 0)
  view().innerHTML = `${head}${yearChips(d)}
    <div class="table-wrap biz-months"><table>
      <thead><tr><th scope="col">April ${d.fy} to March ${d.fy + 1}</th>${months.map((m) => `<th scope="col" class="num"><button class="small ghost" data-month="${m.month}" aria-label="Edit ${esc(monthLabel(m.month))}">${icon('edit')} ${esc(shortMonth(m.month))}</button></th>`).join('')}<th scope="col" class="num">Total so far</th></tr></thead>
      <tbody>
        ${row('Community food billed', (m) => m.sales.community, { own: (m) => m.typed.billed != null })}
        ${months.some((m) => m.sales.shop) ? row('Website shop sales', (m) => m.sales.shop) : ''}
        ${months.some((m) => m.sales.other) ? row('Other income', (m) => m.sales.other) : ''}
        ${row('Total sales', (m) => m.sales.total, { cls: 'total-row' })}
        ${cats.map((c) => row(c, (m) => exp(m, c).amount, { own: (m) => exp(m, c).typed })).join('')}
        ${row('Total expenses', (m) => m.spent, { cls: 'total-row' })}
        ${row('Profit or loss', (m) => (m.current ? null : m.profit), { cls: 'total-row profit-row' })}
        ${row('Received from customers', (m) => m.received, { own: (m) => m.typed.received != null })}
        ${row('Still to collect at month end', (m) => m.outstanding, { own: (m) => m.typed.outstanding != null, sum: false })}
        ${row('Food made, kg', (m) => m.kg, { own: (m) => m.typed.kg != null, fmt: kgText })}
        ${row('Feeding spots', (m) => m.spots, { own: (m) => m.typed.spots != null, fmt: kgText, sum: false })}
      </tbody></table></div>
    <p class="muted">Tap a month to change its figures. Figures with an orange dot were typed in; the rest come from the app: community bills, shop sales, purchases, payroll and expense entries. The total counts finished months only.</p>`
  const wrap = $('.biz-months')
  // newest months first in view, starting on a whole column beside the sticky names
  const [names, ...cols] = wrap.querySelectorAll('thead th')
  const starts = cols.map((c) => c.offsetLeft - names.offsetWidth)
  const end = wrap.scrollWidth - wrap.clientWidth
  wrap.scrollLeft = starts.findLast((x) => x <= end) ?? 0
  $$('[data-month]').forEach((b) => (b.onclick = () => monthForm(months.find((m) => m.month === b.dataset.month))))
  bindYears()
}

function monthForm(m) {
  const appHint = (v, f = whole) => (v ? `App: ${f(v)}` : '')
  const field = (name, label, value, hint, attrs = 'step="0.01"') =>
    `<label>${esc(label)}<input name="${name}" type="number" min="0" ${attrs} inputmode="decimal" value="${esc(value ?? '')}" placeholder="${esc(hint)}"></label>`
  const t = m.typed
  const body = `<p class="muted" style="margin:0">Leave a box empty to use what the app works out (shown in grey).</p>
    <h4>Community food</h4>
    <div class="biz-fields">
      ${field('billed', 'Billed to customers (₹)', rupeeInput(t.billed), appHint(m.app.billed))}
      ${field('received', 'Received (₹)', rupeeInput(t.received), appHint(m.app.received))}
      ${field('outstanding', 'Still to collect at month end (₹)', rupeeInput(t.outstanding), appHint(m.app.outstanding))}
      ${field('kg', 'Food made (kg)', t.kg, appHint(m.app.kg, (v) => num(v)))}
      ${field('spots', 'Feeding spots', t.spots, appHint(m.app.spots, (v) => num(v)), 'step="1"')}
    </div>
    <h4>Expenses by category</h4>
    <div class="biz-exp">${m.expenses.map((e, i) => `<div class="biz-exp-row"><label for="amt-${i}">${esc(e.category)}</label>
      <input id="amt-${i}" data-amount="${i}" type="number" min="0" step="0.01" inputmode="decimal" value="${e.typed ? rupeeInput(e.amount) : ''}" placeholder="${esc(appHint(e.app) || '₹')}" aria-label="${esc(e.category)} amount in rupees">
      <textarea data-details="${i}" rows="1" maxlength="500" placeholder="What it was for" aria-label="${esc(e.category)} details">${esc(e.details)}</textarea></div>`).join('')}</div>
    <label>Notes<textarea name="notes" class="biz-notes" rows="2" maxlength="500">${esc(m.notes)}</textarea></label>
    <div class="biz-sum" id="biz-sum" aria-live="polite"></div>`
  const paise = (v) => (v === '' ? null : toPaise(v))
  openDialog(monthLabel(m.month), body, {
    wide: true,
    onOpen: (form) => {
      const show = () => {
        const spent = m.expenses.reduce((n, e, i) => n + (paise(form.querySelector(`[data-amount="${i}"]`).value) ?? e.app), 0)
        const sales = (paise(form.elements.billed.value) ?? m.app.billed ?? 0) + m.sales.shop + m.sales.other
        $('#biz-sum', form).innerHTML = `<span>Sales <b>${whole(sales)}</b></span><span>Expenses <b>${whole(spent)}</b></span><span>${sales < spent ? 'Loss' : 'Profit'} <b>${whole(Math.abs(sales - spent))}</b></span>`
      }
      // Details boxes grow with their text.
      const grow = (el) => { el.style.height = 'auto'; el.style.height = `${el.scrollHeight + 2}px` }
      form.oninput = (e) => { if (e.target.tagName === 'TEXTAREA') grow(e.target); show() }
      show()
      requestAnimationFrame(() => form.querySelectorAll('.biz-exp textarea').forEach(grow))
    },
    onSubmit: (form) => {
      const v = (n) => form.elements[n].value
      const n = (x) => (x === '' ? null : Number(x))
      const expenses = m.expenses.map((e, i) => ({ category: e.category, amount: paise(form.querySelector(`[data-amount="${i}"]`).value), details: form.querySelector(`[data-details="${i}"]`).value }))
      const lost = expenses.find((e) => e.details.trim() && e.amount === null)
      if (lost) throw new Error(`${lost.category}: enter the amount too, or clear the details.`)
      return api(`/admin/accounts/month/${m.month}`, {
        method: 'PUT',
        body: { billed: paise(v('billed')), received: paise(v('received')), outstanding: paise(v('outstanding')), kg: n(v('kg')), spots: n(v('spots')), notes: v('notes'), expenses },
      })
    },
    successMsg: `${monthLabel(m.month)} saved`,
  })
}
