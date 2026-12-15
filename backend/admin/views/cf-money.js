// Community food money pages: bills & payments, purchasing & stock, staff & payroll.
import { api, ask, empty, esc, fmtDay, icon, openForm, pageHead, plural, refresh, save, stat, todayIST, toast, view, waLink } from '../lib.js'
import { bindMonthPicker, curMonth, dayNum, dialogForm, kg, money, monthLabel, monthPicker, num, qty, toPaise, val, WD, weekdayOf } from './cf-lib.js'

// ================================================================ bills

let billMonth = ''
let billFilter = 'ALL'
let billSearch = ''
const STATUS = { PENDING: ['Pending', 's-pending'], PARTIAL: ['Partial', 's-partial'], PAID: ['Paid', 's-settled'], CREDIT: ['Credit', 's-active'], FREE: ['Free', ''], NONE: ['Nothing due', ''] }
const statusPill = (s) => `<span class="pill ${STATUS[s][1]}">${STATUS[s][0]}</span>`

export async function cfBills() {
  billMonth ||= curMonth()
  const b = await api(`/admin/community/bills?month=${billMonth}`)
  const counts = Object.fromEntries(Object.keys(STATUS).map((k) => [k, b.rows.filter((r) => r.status === k).length]))
  const shown = () => {
    const q = billSearch.trim().toLowerCase()
    return b.rows.filter((r) => (billFilter === 'ALL' || r.status === billFilter) && (!q || `${r.name} ${r.phone} ${r.areas.join(' ')}`.toLowerCase().includes(q)))
      .filter((r) => r.isActive || r.balancePaise || r.bill?.totalPaise)
  }
  const pending = b.rows.filter((r) => r.balancePaise > 0)
  const isPast = billMonth < curMonth()
  view().innerHTML = `${pageHead('Bills & payments', "Bill = kg × price + delivery. Last month's balance comes in by itself; anything unpaid moves to the next month.",
    `<button class="ghost" id="bulk">${icon('message')} Reminders (${pending.length})</button><button class="primary" id="pay">${icon('plus')} Record payment</button>`)}
    ${monthPicker('bmonth', billMonth)}
    ${b.closed ? `<div class="callout">${icon('alert')}<div>${esc(monthLabel(billMonth))} is closed: its bills are frozen. <button class="small ghost" id="reopen">Reopen month</button></div></div>`
      : isPast ? `<div class="callout">${icon('alert')}<div>${esc(monthLabel(billMonth))} is over. Close it to freeze its bills, so later price or calendar edits can't change them. <button class="small" id="close">Close month</button></div></div>` : ''}
    <div class="stats">
      ${stat('Billed this month', money(b.totals.billedPaise), kg(b.totals.kg))}
      ${stat('Brought forward', money(b.totals.broughtForwardPaise), 'from earlier months')}
      ${stat('Received', money(b.totals.receivedPaise), plural(b.totals.payments, 'payment'))}
      ${stat('Outstanding', money(b.totals.outstandingPaise), `${counts.PENDING} pending · ${counts.PARTIAL} partial`, 'hot')}
    </div>
    <div class="toolbar"><input id="q" placeholder="Search customer" value="${esc(billSearch)}"></div>
    <div class="chips" style="margin-bottom:12px">${['ALL', 'PENDING', 'PARTIAL', 'PAID', 'CREDIT', 'FREE'].map((k) => `<button class="chip ${billFilter === k ? 'on' : ''}" data-f="${k}">${k === 'ALL' ? 'All' : STATUS[k][0]} <b>${k === 'ALL' ? b.rows.length : counts[k]}</b></button>`).join('')}</div>
    <div id="blist"></div>`
  // Only the list is redrawn while searching, so the search box (and the phone keyboard) stays put.
  const list$ = document.getElementById('blist')
  const drawList = () => {
    const rows = shown()
    list$.innerHTML = `${rows.length ? `<div class="table-wrap stack cf-bills"><table class="rows"><thead><tr><th>Bill</th><th class="num">Kg</th><th class="num">This month</th><th class="num">Brought fwd</th><th class="num">Received</th><th class="num">Balance</th><th></th></tr></thead><tbody>
        ${rows.map((r) => `<tr><td><a href="#" data-open="${esc(r.accountId)}"><b>${esc(r.name)}</b></a> ${statusPill(r.status)}<div class="muted">${esc(r.areas.join(', '))}${r.spots > 1 ? ` · ${r.spots} spots` : ''}</div>
            <div class="cf-phone muted">${num(r.bill?.kg ?? 0)} kg · this month ${money(r.bill?.totalPaise ?? 0)} · brought fwd ${money(r.broughtForwardPaise)} · received ${money(r.receivedPaise)}</div></td>
          <td class="num cf-pc">${num(r.bill?.kg ?? 0)}</td><td class="num cf-pc">${money(r.bill?.totalPaise ?? 0)}</td><td class="num cf-pc">${money(r.broughtForwardPaise)}</td>
          <td class="num cf-pc">${money(r.receivedPaise)}</td><td class="num"><span class="cf-phone muted">Balance </span><b>${money(r.balancePaise)}</b></td>
          <td class="num"><div class="item-actions" style="justify-content:flex-end">${r.balancePaise > 0 && r.phone ? `<a class="btn small ghost" target="_blank" rel="noopener" href="${esc(waLink(r.phone, r.reminder))}">${icon('message')} Remind</a>` : ''}<button class="small ghost" data-payfor="${esc(r.accountId)}">${icon('rupee')} Paid</button></div></td></tr>`).join('')}
      </tbody></table></div>` : empty('No bills match.', '🧾')}`
    list$.querySelectorAll('[data-payfor]').forEach((x) => (x.onclick = () => paymentForm(b.rows, x.dataset.payfor)))
    list$.querySelectorAll('[data-open]').forEach((x) => (x.onclick = (e) => { e.preventDefault(); statement(b.rows.find((r) => r.accountId === x.dataset.open)) }))
  }
  drawList()
  bindMonthPicker('bmonth', billMonth, (m) => { billMonth = m; refresh() })
  const q$ = document.getElementById('q')
  q$.oninput = () => { billSearch = q$.value; drawList() }
  view().querySelectorAll('[data-f]').forEach((x) => (x.onclick = () => { billFilter = x.dataset.f; refresh() }))
  document.getElementById('pay').onclick = () => paymentForm(b.rows)
  document.getElementById('bulk').onclick = () => bulkReminders(pending)
  document.getElementById('close')?.addEventListener('click', () => ask(`Close ${monthLabel(billMonth)}? Its bills will be frozen as they are now.`) && save(() => api(`/admin/community/months/${billMonth}/close`, { method: 'POST' }), 'Month closed'))
  document.getElementById('reopen')?.addEventListener('click', () => ask(`Reopen ${monthLabel(billMonth)}? Its bills will follow the calendar and prices again.`) && save(() => api(`/admin/community/months/${billMonth}/close`, { method: 'DELETE' }), 'Month reopened'))
}

async function paymentForm(rows, accountId) {
  const r = rows.find((x) => x.accountId === accountId)
  const v = await openForm('Record payment', [
    { name: 'account', label: 'Bill', type: 'select', value: accountId ?? '', options: rows.map((x) => ({ value: x.accountId, label: `${x.name} · balance ${money(x.balancePaise)}` })) },
    { name: 'paidOn', label: 'Date paid', type: 'date', value: todayIST(), required: true },
    { name: 'amount', label: 'Amount (₹)', type: 'number', step: '0.01', value: r && r.balancePaise > 0 ? r.balancePaise / 100 : '', required: true, inputmode: 'decimal' },
    { name: 'method', label: 'Method', type: 'select', value: 'UPI', options: ['UPI', 'Cash', 'Bank transfer', 'Cheque', 'Other'].map((m) => ({ value: m, label: m })) },
    { name: 'reference', label: 'Transaction id (optional)', value: '' },
    { name: 'month', label: 'For which month', type: 'month', value: billMonth, help: 'Usually this month. A payment made at the end of last month for this month goes here too.' },
    { name: 'notes', label: 'Note (optional)', value: '' },
  ], 'Save payment')
  if (!v) return
  save(() => api('/admin/community/payments', { method: 'POST', body: { accountId: v.account, paidOn: v.paidOn, amountPaise: toPaise(v.amount), method: v.method, reference: v.reference, month: v.month, notes: v.notes } }), 'Payment saved')
}

async function statement(r) {
  const b = r.bill
  const form = await dialogForm(`${r.name} · ${monthLabel(billMonth)}`, `
    <table class="rows">
      ${(b?.lines ?? []).map((l) => `<tr><td>${esc(l.spot)} · ${esc(l.item)}<div class="muted">${num(l.kg)} kg × ${money(l.pricePaise)} · ${plural(l.days, 'day')}</div></td><td class="num">${money(l.foodPaise)}</td></tr>`).join('') || '<tr><td colspan="2" class="muted">No deliveries this month.</td></tr>'}
      ${b?.deliveryPaise ? `<tr><td>Delivery · ${plural(b.days, 'day')}</td><td class="num">${money(b.deliveryPaise)}</td></tr>` : ''}
      ${b?.gstPaise ? `<tr><td>GST</td><td class="num">${money(b.gstPaise)}</td></tr>` : ''}
      <tr><td>Brought forward</td><td class="num">${money(r.broughtForwardPaise)}</td></tr>
      <tr><td><b>Total due</b></td><td class="num"><b>${money(r.totalDuePaise)}</b></td></tr>
      ${r.payments.map((p) => `<tr><td>Paid ${esc(fmtDay(p.paidOn))} · ${esc(p.method)}${p.reference ? ` · ${esc(p.reference)}` : ''} <button type="button" class="small ghost" data-delpay="${esc(p.id)}">Remove</button></td><td class="num">−${money(p.amountPaise)}</td></tr>`).join('')}
      <tr><td><b>Balance</b></td><td class="num"><b>${money(r.balancePaise)}</b></td></tr>
    </table>
    ${b?.lines?.length ? `<details><summary>Daily breakdown</summary><table class="rows">${b.lines.flatMap((l) => l.daily.map((d) => `<tr><td>${esc(fmtDay(d.date))}${b.lines.length > 1 ? ` · ${esc(l.spot)}` : ''}</td><td class="num">${num(d.kg)} kg</td></tr>`)).join('')}</table></details>` : ''}
    <div class="item-actions">${r.phone ? `<a class="btn small primary" target="_blank" rel="noopener" href="${esc(waLink(r.phone, r.reminder))}">${icon('message')} WhatsApp reminder</a>` : ''}
      <button type="button" class="small ghost" id="copyrem">Copy message</button></div>`, {
    submit: 'Close',
    wide: true,
    bind: (f) => {
      f.querySelector('#copyrem').onclick = () => navigator.clipboard?.writeText(r.reminder).then(() => toast('Message copied'))
      f.querySelectorAll('[data-delpay]').forEach((x) => (x.onclick = async () => {
        if (!ask('Remove this payment?')) return
        try { await api(`/admin/community/payments/${x.dataset.delpay}`, { method: 'DELETE' }); document.getElementById('dialog').close(); toast('Payment removed'); refresh() } catch (err) { toast(err.message) }
      }))
    },
  })
  return form
}

async function bulkReminders(pending) {
  await dialogForm(`Reminders · ${monthLabel(billMonth)}`, pending.length ? `<p class="muted">Tap each one to open WhatsApp with their bill and daily breakdown.</p>
    <table class="rows">${pending.sort((a, b) => b.balancePaise - a.balancePaise).map((r) => `<tr><td><b>${esc(r.name)}</b> ${statusPill(r.status)}<div class="muted">${esc(r.phone || 'No phone')}</div></td><td class="num">${money(r.balancePaise)}</td>
      <td class="num">${r.phone ? `<a class="btn small ghost" target="_blank" rel="noopener" href="${esc(waLink(r.phone, r.reminder))}">${icon('message')} Send</a>` : ''}</td></tr>`).join('')}</table>` : '<p>Everyone is paid up.</p>', { submit: 'Close', wide: true })
}

// ================================================================ purchasing and stock

let buyMonth = ''

export async function cfPurchasing() {
  buyMonth ||= curMonth()
  const p = await api(`/admin/community/purchasing?month=${buyMonth}`)
  const range = (s) => (s.needFrom ? (s.needFrom === s.needTo ? fmtDay(s.needFrom) : `${fmtDay(s.needFrom)} – ${fmtDay(s.needTo)}`) : '')
  const toBuy = p.stock.filter((s) => s.buyDays > 0)
  const tracked = p.stock.filter((s) => s.trackStock)
  view().innerHTML = `${pageHead('Purchasing & stock', 'What to buy for the coming days (from the calendar), less what is already in stock.', `<button class="ghost" id="count">Stock count</button><button class="primary" id="add">${icon('plus')} Add purchase</button>`)}
    <div class="grid-2">
      <div class="card"><h2>To buy</h2><p class="muted">Each ingredient is bought its own number of days ahead (Recipes &amp; costs).</p>
        <div class="table-wrap"><table class="rows"><thead><tr><th>Ingredient</th><th class="num">Needed</th><th class="num">In stock</th><th class="num">Buy</th></tr></thead><tbody>
        ${toBuy.map((s) => `<tr><td><b>${esc(s.name)}</b><div class="muted">${s.buyDays} day${s.buyDays === 1 ? '' : 's'} · ${esc(range(s))}</div></td><td class="num">${qty(s.need, s.unit)}</td>
          <td class="num">${s.onHand == null ? '<span class="muted">—</span>' : qty(Math.max(0, s.onHand), s.unit)}</td><td class="num"><b>${s.toBuy ? qty(s.toBuy, s.unit) : '—'}</b></td></tr>`).join('')}</tbody></table></div></div>
      <div class="card"><h2>Stock now</h2><p class="muted">Purchases minus what production used. Do a stock count any time to correct it.</p>
        <div class="table-wrap"><table class="rows"><thead><tr><th>Item</th><th class="num">In stock</th><th class="num">Used a day</th><th class="num">Lasts</th></tr></thead><tbody>
        ${tracked.map((s) => `<tr><td><b>${esc(s.name)}</b></td><td class="num">${s.onHand == null ? '<span class="muted">No count yet</span>' : `${s.onHand < 0 ? '<span class="pill off">Short</span> ' : ''}${qty(s.onHand, s.unit)}`}</td><td class="num">${qty(s.usePerDay, s.unit)}</td>
          <td class="num">${s.lastsDays == null ? '—' : `<span class="pill ${s.lastsDays < (s.buyDays || 1) ? 'warn' : ''}">${num(s.lastsDays, 1)} days</span>`}</td></tr>`).join('')}</tbody></table></div></div>
    </div>
    <div class="section-title"><h2>Purchases</h2><span class="muted">${money(p.spentPaise)} spent · ${money(p.unpaidPaise)} unpaid</span></div>
    ${monthPicker('pmonth', buyMonth)}
    ${p.purchases.length ? `<div class="card" style="padding:4px 10px"><div class="table-wrap"><table class="rows"><thead><tr><th>Date</th><th>Item</th><th class="num">Qty</th><th class="num">Total</th><th>Paid</th><th></th></tr></thead><tbody>
      ${p.purchases.map((x) => `<tr><td>${esc(fmtDay(x.boughtOn))}<div class="muted">${esc(x.supplier)}</div></td><td>${esc(x.ingredient)}</td><td class="num">${qty(x.qty, x.unit)}<div class="muted">${money(x.ratePaise)}/${esc(x.unit)}</div></td><td class="num">${money(x.totalPaise)}</td>
        <td>${x.isPaid ? `<span class="pill s-settled">Paid${x.method ? ` · ${esc(x.method)}` : ''}</span>` : '<span class="pill s-pending">Unpaid</span>'}</td><td class="num"><button class="small ghost" data-edit="${esc(x.id)}">Edit</button></td></tr>`).join('')}
    </tbody></table></div></div>` : empty('No purchases this month yet.', '🛒')}`
  bindMonthPicker('pmonth', buyMonth, (m) => { buyMonth = m; refresh() })
  document.getElementById('add').onclick = () => purchaseForm(p)
  document.getElementById('count').onclick = () => stockCount(p)
  view().querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => purchaseForm(p, p.purchases.find((x) => x.id === b.dataset.edit))))
}

async function purchaseForm(p, x) {
  const need = p.stock.find((s) => s.toBuy > 0)
  const v = await openForm(x ? 'Edit purchase' : 'Add purchase', [
    { name: 'boughtOn', label: 'Date', type: 'date', value: x?.boughtOn ?? todayIST(), required: true },
    { name: 'ingredientId', label: 'Item', type: 'select', value: x?.ingredientId ?? need?.id ?? '', options: p.ingredients.map((g) => ({ value: g.id, label: `${g.name} (${g.unit})` })) },
    { name: 'qty', label: 'Quantity', type: 'number', step: '0.001', value: x?.qty ?? (need ? Math.ceil(need.toBuy) : ''), required: true, inputmode: 'decimal' },
    { name: 'rate', label: 'Rate per unit (₹)', type: 'number', step: '0.01', value: x ? x.ratePaise / 100 : '', inputmode: 'decimal' },
    { name: 'total', label: 'Total (₹), if different from quantity × rate', type: 'number', step: '0.01', value: '', inputmode: 'decimal' },
    { name: 'supplier', label: 'Supplier', value: x?.supplier ?? '', list: p.suppliers },
    { name: 'paid', label: 'Paid', type: 'checkbox', value: x?.isPaid ?? false },
    { name: 'method', label: 'Paid by', type: 'select', value: x?.method ?? 'UPI', options: ['UPI', 'Cash', 'Bank transfer', 'Credit'].map((m) => ({ value: m, label: m })) },
    { name: 'notes', label: 'Notes', value: x?.notes ?? '' },
    ...(x ? [{ name: 'delete', label: 'Delete this purchase', type: 'checkbox', value: false }] : []),
  ])
  if (!v) return
  if (v.delete) return ask('Delete this purchase?') && save(() => api(`/admin/community/purchases/${x.id}`, { method: 'DELETE' }), 'Deleted')
  const body = { boughtOn: v.boughtOn, ingredientId: v.ingredientId, qty: Number(v.qty), ratePaise: toPaise(v.rate), supplier: v.supplier, isPaid: v.paid, method: v.paid ? v.method : '', notes: v.notes,
    ...(v.total ? { totalPaise: toPaise(v.total) } : {}) }
  save(() => api(x ? `/admin/community/purchases/${x.id}` : '/admin/community/purchases', { method: x ? 'PATCH' : 'POST', body }))
}

async function stockCount(p) {
  const tracked = p.stock.filter((s) => s.trackStock)
  const form = await dialogForm('Stock count', `<p class="muted">What is in the store at the end of the day. Leave blank to keep the current figure.</p>
    <label>Counted on<input type="date" name="on" value="${todayIST()}"></label>
    ${tracked.map((s) => `<label>${esc(s.name)} (${esc(s.unit)})<input type="number" step="0.001" min="0" inputmode="decimal" name="c_${esc(s.id)}" placeholder="${s.onHand == null ? '' : num(Math.max(0, s.onHand), 3)}"></label>`).join('')}`, { submit: 'Save count' })
  if (!form) return
  const counts = tracked.map((s) => ({ ingredientId: s.id, qty: val(form, `c_${s.id}`) })).filter((c) => c.qty !== '').map((c) => ({ ...c, qty: Number(c.qty) }))
  if (!counts.length) return
  save(() => api('/admin/community/stock-counts', { method: 'POST', body: { countedOn: val(form, 'on'), counts } }), 'Stock count saved')
}

// ================================================================ staff and payroll

let payMonth = ''

export async function cfPayroll() {
  payMonth ||= curMonth()
  const p = await api(`/admin/community/payroll?month=${payMonth}`)
  const today = todayIST()
  const dates = Array.from({ length: p.days }, (_, i) => `${payMonth}-${String(i + 1).padStart(2, '0')}`)
  const inRange = (r, d) => d >= r.joinedOn && (!r.leftOn || d <= r.leftOn)
  const absences = p.rows.reduce((n, r) => n + r.absences, 0)
  view().innerHTML = `${pageHead('Staff & payroll', 'Everyone is present unless marked. Tap a day to switch present → absent → half day. Pay = monthly salary ÷ days in the month × days worked.',
    `<button class="primary" id="add">${icon('plus')} Add staff</button>`)}
    ${monthPicker('smonth', payMonth)}
    <div class="stats">${stat('Payroll this month', money(p.totalPaise), 'if attendance stays as it is', 'hot')}${stat('Staff', String(p.rows.length))}${stat('Absences', `${num(absences, 1)} days`)}${stat('Paid so far', money(p.rows.reduce((n, r) => n + r.paidPaise, 0)))}</div>
    ${p.rows.length ? `<div class="card cf-scroll" style="padding:0"><table class="calgrid att"><thead><tr><th class="name">Staff</th>${dates.map((d) => `<th class="${d === today ? 'today' : ''}">${dayNum(d)}<span class="wk">${WD[weekdayOf(d)]}</span></th>`).join('')}</tr></thead><tbody>
      ${p.rows.map((r) => `<tr><td class="name"><b>${esc(r.name)}</b><small>${esc(r.role)}</small></td>${dates.map((d) => {
        if (!inRange(r, d)) return '<td class="zero">·</td>'
        const m = r.marks[d]
        const cls = m === 'A' ? 'a' : m === 'H' ? 'h' : d > today ? 'future' : 'p'
        return `<td class="${cls} ${d === today ? 'today' : ''}"><button type="button" data-att="${esc(r.id)}|${d}|${m || 'P'}" aria-label="${esc(r.name)} ${d}">${m === 'A' ? 'A' : m === 'H' ? '½' : 'P'}</button></td>`
      }).join('')}</tr>`).join('')}</tbody></table></div>
    <div class="card" style="margin-top:14px;padding:4px 10px"><div class="table-wrap"><table class="rows"><thead><tr><th>Staff</th><th class="num">Days worked</th><th class="num">Salary</th><th class="num">Earned so far</th><th class="num">Paid</th><th class="num">To pay</th><th></th></tr></thead><tbody>
      ${p.rows.map((r) => `<tr><td><b>${esc(r.name)}</b><div class="muted">${money(r.dailyPaise)}/day</div></td><td class="num">${num(r.workedSoFar, 1)}</td><td class="num">${money(r.salaryPaise)}</td><td class="num">${money(r.earnedPaise)}</td>
        <td class="num">${money(r.paidPaise)}${r.payments.length ? `<div class="muted">${r.payments.map((x) => `${x.kind === 'ADVANCE' ? 'Advance' : 'Salary'} ${esc(fmtDay(x.paidOn))}`).join('<br>')}</div>` : ''}</td><td class="num"><b>${money(r.toPayPaise)}</b></td>
        <td class="num"><div class="item-actions" style="justify-content:flex-end"><button class="small ghost" data-pay="${esc(r.id)}">${icon('rupee')} Pay</button><button class="small ghost" data-edit="${esc(r.id)}">Edit</button></div></td></tr>`).join('')}
    </tbody></table></div></div>` : empty('No staff yet. Add the kitchen and delivery team to track attendance and pay.', '🧑‍🍳')}`
  bindMonthPicker('smonth', payMonth, (m) => { payMonth = m; refresh() })
  document.getElementById('add').onclick = () => staffForm()
  view().querySelectorAll('[data-att]').forEach((b) => (b.onclick = async () => {
    const [staffId, date, cur] = b.dataset.att.split('|')
    const next = { P: 'A', A: 'H', H: 'P' }[cur]
    try { await api('/admin/community/attendance', { method: 'PUT', body: { staffId, date, status: next } }); refresh() } catch (err) { toast(err.message) }
  }))
  view().querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => staffForm(p.rows.find((r) => r.id === b.dataset.edit))))
  view().querySelectorAll('[data-pay]').forEach((b) => (b.onclick = () => payForm(p.rows.find((r) => r.id === b.dataset.pay))))
}

async function staffForm(s) {
  const v = await openForm(s ? `Edit ${s.name}` : 'Add staff', [
    { name: 'name', label: 'Name', value: s?.name ?? '', required: true },
    { name: 'role', label: 'Work', value: s?.role ?? '', list: ['Food Production', 'Packing and Delivery', 'Cleaning', 'Admin and Food Production'] },
    { name: 'phone', label: 'Phone', value: s?.phone ?? '', inputmode: 'tel' },
    { name: 'salary', label: 'Monthly salary (₹)', type: 'number', step: '1', value: s ? s.salaryPaise / 100 : '', required: true },
    { name: 'joinedOn', label: 'Joined on', type: 'date', value: s?.joinedOn ?? todayIST(), required: true },
    { name: 'leftOn', label: 'Left on (leave blank if still working)', type: 'date', value: s?.leftOn ?? '' },
  ])
  if (!v) return
  const body = { name: v.name, role: v.role, phone: v.phone, salaryPaise: toPaise(v.salary), joinedOn: v.joinedOn, leftOn: v.leftOn || null }
  save(() => api(s ? `/admin/community/staff/${s.id}` : '/admin/community/staff', { method: s ? 'PATCH' : 'POST', body }))
}

async function payForm(r) {
  const v = await openForm(`Pay ${r.name}`, [
    { name: 'kind', label: 'Type', type: 'select', value: 'SALARY', options: [{ value: 'SALARY', label: 'Salary' }, { value: 'ADVANCE', label: 'Advance' }] },
    { name: 'amount', label: 'Amount (₹)', type: 'number', step: '1', value: r.toPayPaise > 0 ? Math.round(r.toPayPaise / 100) : '', required: true },
    { name: 'paidOn', label: 'Date', type: 'date', value: todayIST(), required: true },
    { name: 'notes', label: 'Note', value: '' },
  ], 'Save')
  if (!v) return
  save(() => api('/admin/community/staff-payments', { method: 'POST', body: { staffId: r.id, month: payMonth, kind: v.kind, amountPaise: toPaise(v.amount), paidOn: v.paidOn, notes: v.notes } }), 'Saved')
}
