// Accounts: the whole business by month (business.js), shop profit and loss, GST collected vs paid, expenses and other income, cash and bank books,
// and exports for the accountant.
import { $, $$, api, ask, download, empty, esc, fmtDate, icon, openForm, pageHead, plural, rankBars, refresh, rupees, save, stat, toast, toPaise, todayIST, view } from '../lib.js'
import { businessTab, monthsTab } from './business.js'
import { METHOD_LABELS, METHODS, periodRange, rupeeInput, tabs } from './books-lib.js'

let tab = 'business'
let period = 'month'
let custom = {}

const signed = (p) => `${p < 0 ? '−' : ''}${rupees(Math.abs(p))}`

export async function accounts() {
  const r = periodRange(period, custom)
  const q = `from=${r.from}&to=${r.to}`
  const yearly = tab === 'business' || tab === 'months'
  const head = `${pageHead('Accounts', 'Growth, profit, expenses and your cash and bank books.', `<button class="ghost" id="acc-settings">${icon('more')} Settings</button><button id="add-expense">${icon('plus')} Expense</button>`)}
    ${tabs([['business', 'Dashboard'], ['months', 'Month by month'], ['entries', 'Expenses & income'], ['CASH', 'Cash book'], ['BANK', 'Bank book'], ['overview', 'Shop profit & GST'], ['export', 'For accountant']], tab)}
    ${yearly ? '' : `<div class="chips">${[['month', 'This month'], ['last-month', 'Last month'], ['fy', 'This financial year'], ['custom', 'Pick dates']].map(([k, l]) => `<button class="chip ${k === period ? 'on' : ''}" data-period="${k}">${l}</button>`).join('')}
      ${period === 'custom' ? `<input type="date" id="c-from" value="${r.from}" aria-label="From" style="width:auto"> <input type="date" id="c-to" value="${r.to}" aria-label="To" style="width:auto">` : ''}
      <span class="muted" style="align-self:center">${esc(fmtDate(r.from))} to ${esc(fmtDate(r.to))}</span></div>`}`
  if (tab === 'business') await businessTab(head)
  else if (tab === 'months') await monthsTab(head)
  else if (tab === 'entries') await entriesTab(head, q)
  else if (tab === 'CASH' || tab === 'BANK') await bookTab(head, q, tab)
  else if (tab === 'export') exportTab(head, r)
  else await overviewTab(head, q)
  $$('[data-tab]').forEach((b) => (b.onclick = () => { tab = b.dataset.tab; refresh() }))
  $$('[data-period]').forEach((b) => (b.onclick = () => { period = b.dataset.period; if (period === 'custom') custom = { from: r.from, to: r.to }; refresh() }))
  ;['c-from', 'c-to'].forEach((id) => $(`#${id}`) && ($(`#${id}`).onchange = () => { custom = { from: $('#c-from').value, to: $('#c-to').value }; refresh() }))
  $('#add-expense').onclick = () => entryForm({ kind: 'EXPENSE' })
  $('#acc-settings').onclick = settingsForm
}

// ---- Profit and loss + GST ----

async function overviewTab(head, q) {
  const s = await api(`/admin/accounts/summary?${q}`)
  const pl = s.profitAndLoss
  const g = s.gstSummary
  const row = (label, amount, opts = {}) =>
    `<tr${opts.total ? ' class="total-row"' : ''}><td>${opts.indent ? '<span style="padding-left:14px"></span>' : ''}${opts.total ? `<b>${esc(label)}</b>` : esc(label)}${opts.note ? `<div class="muted">${opts.note}</div>` : ''}</td><td class="num">${opts.total ? `<b>${signed(amount)}</b>` : signed(amount)}</td></tr>`
  view().innerHTML = `${head}
    <p class="muted">The website shop only. Community food is in Dashboard and Month by month.</p>
    ${!g.registered ? `<div class="callout">${icon('alert')}<div>GST isn’t worked out because there’s no GSTIN in your invoice settings. Sales below are what customers paid.</div></div>` : ''}
    <div class="stats">
      ${stat('Profit', signed(pl.profit), pl.margin == null || Math.abs(pl.margin) > 100 ? '' : `${pl.margin}% of sales`, pl.profit < 0 ? 'warn' : 'hot')}
      ${stat('Sales', rupees(pl.sales.net), `${plural(pl.sales.orders, 'order')}${pl.sales.subscriptions ? ` + ${plural(pl.sales.subscriptions, 'plan')}` : ''}`)}
      ${stat('Costs', rupees(pl.purchases.amount + pl.expenses.amount), 'bills and expenses')}
      ${stat(g.registered ? 'GST to pay' : 'GST', g.registered ? signed(g.payable) : 'Not set up', g.registered ? (g.claimInputGst ? 'after input credit' : 'input credit not claimed') : '')}
    </div>
    <div class="grid-2">
      <div class="card"><h2>Profit and loss</h2>
        <div class="table-wrap"><table class="sized-table pl"><tbody>
          ${row(g.registered ? 'Food sales (incl. GST)' : 'Food sales', pl.sales.gross, { note: [pl.sales.kindnessPassedOn ? `Kindness contributions of ${rupees(pl.sales.kindnessPassedOn)} are left out: they go to community dogs.` : '', pl.sales.sponsorships?.count ? `Includes ${rupees(pl.sales.sponsorships.amount)} of streetie meals sponsored (${pl.sales.sponsorships.meals} meals).` : ''].filter(Boolean).join(' ') })}
          ${g.registered ? row(`Less GST on sales (${g.rate}%)`, -pl.sales.gst, { indent: true }) : ''}
          ${g.registered ? row('Net sales', pl.sales.net, { total: true }) : ''}
          ${row(g.claimInputGst ? 'Ingredient and supply bills (before GST)' : 'Ingredient and supply bills', -pl.purchases.amount, { note: plural(pl.purchases.bills, 'bill') })}
          ${row('Gross profit', pl.grossProfit, { total: true })}
          ${pl.otherIncome.lines.map((l) => row(l.category, l.amount, { indent: true })).join('')}
          ${pl.expenses.lines.map((l) => row(l.category, -l.amount, { indent: true })).join('')}
          ${row('Net profit', pl.profit, { total: true })}
        </tbody></table></div>
        <p class="muted" style="margin:10px 0 0">Orders count on their delivery date, meal plans when bought, bills on their bill date.${pl.stock.used ? ` Stock used in cooking this period was worth ${rupees(pl.stock.used)}${pl.stock.wasted ? `, and ${rupees(pl.stock.wasted)} was wasted` : ''}.` : ''}</p>
        ${pl.outsideProfit.length ? `<p class="muted" style="margin:6px 0 0">Not in profit: ${pl.outsideProfit.map((l) => `${esc(l.category)} ${rupees(l.amount)}`).join(', ')}.</p>` : ''}
      </div>
      <div style="display:grid;gap:14px;align-content:start">
        <div class="card"><h2>GST</h2>
          ${g.registered ? `<div class="table-wrap"><table class="sized-table"><tbody>
            ${row('Collected on sales', g.outputGst)}
            ${row('Paid on supplier bills', g.inputFromBills, { indent: true })}
            ${row('Paid on expenses', g.inputFromExpenses, { indent: true })}
            ${row(g.claimInputGst ? 'To pay (collected − paid)' : 'To pay', g.payable, { total: true })}
          </tbody></table></div>
          ${g.fromInvoices ? `<p class="muted" style="margin:8px 0 0">GST on the ${plural(g.fromInvoices.invoices, 'invoice')} sent this period: ${rupees(g.fromInvoices.gst)}.</p>` : ''}
          <p class="muted" style="margin:8px 0 0">${g.claimInputGst ? 'Input GST is taken off what you owe.' : 'Input GST isn’t taken off (change in Settings if your GST scheme allows input credit).'} Check the final return with your accountant.</p>`
            : '<p class="muted">Add your GSTIN under Invoice settings to see GST collected and paid.</p>'}
        </div>
        <div class="card"><h2>Where you stand today</h2>
          <div class="table-wrap"><table class="sized-table"><tbody>
            ${row('Cash in hand', s.position.cash)}
            ${row('Bank (UPI, transfers)', s.position.bank)}
            ${row('Customers owe you', s.position.owedByCustomers)}
            ${row('Stock in the kitchen', s.position.stockValue)}
            ${row('You owe suppliers', -s.position.owedToSuppliers)}
          </tbody></table></div>
          ${!s.settings.booksFrom ? '<p class="muted" style="margin:8px 0 0">Set your opening cash and bank balances in Settings so these match your real balances.</p>' : ''}
        </div>
        <div class="card"><h2>Money that moved</h2>
          <div class="table-wrap"><table class="sized-table"><tbody>
            ${row('From customers (UPI and online)', s.moneyMoved.fromCustomers.bank)}
            ${row('From customers (cash)', s.moneyMoved.fromCustomers.cash)}
            ${row('Other money in', s.moneyMoved.otherIncome)}
            ${row('Paid to suppliers', -s.moneyMoved.toSuppliers)}
            ${row('Expenses paid', -s.moneyMoved.expenses)}
          </tbody></table></div>
        </div>
      </div>
    </div>`
}

// ---- Expenses and other income ----

async function entriesTab(head, q) {
  const [m, settings] = await Promise.all([api(`/admin/money?${q}`), api('/admin/accounts/settings')])
  const expenses = m.byCategory.filter((c) => c.kind === 'EXPENSE')
  const income = m.byCategory.filter((c) => c.kind === 'INCOME')
  view().innerHTML = `${head}
    <div class="toolbar"><button id="add-exp2">${icon('plus')} Expense</button><button class="ghost" id="add-inc">${icon('plus')} Money in</button><button class="ghost" id="add-move">Move cash ↔ bank</button></div>
    <div class="grid-2">
      <div class="card"><h2>Expenses by category</h2>${expenses.length ? rankBars(expenses.map((c) => ({ label: c.category, value: c.amount, note: plural(c.count, 'entry', 'entries') }))) : '<p class="muted">No expenses in this period.</p>'}</div>
      <div class="card"><h2>Other money in</h2>${income.length ? rankBars(income.map((c) => ({ label: c.category, value: c.amount, note: plural(c.count, 'entry', 'entries') }))) : '<p class="muted">Customer payments are counted automatically. Add other money here, like the owner putting money in.</p>'}</div>
    </div>
    <div class="section-title"><h2>Entries</h2><span class="muted">${plural(m.entries.length, 'entry', 'entries')}</span></div>
    ${m.entries.length ? `<div class="table-wrap stack"><table><thead><tr><th>Date</th><th>Category</th><th>Details</th><th>Paid by</th><th class="num">Amount</th><th></th></tr></thead><tbody>
      ${m.entries.map((e) => `<tr><td data-label="Date">${esc(fmtDate(e.date))}</td>
        <td data-label="Category"><b>${esc(e.category)}</b>${e.inProfit || e.kind === 'TRANSFER' ? '' : ' <span class="pill">Not in profit</span>'}</td>
        <td data-label="Details">${esc(e.description)}${e.supplier ? `<div class="muted">${esc(e.supplier.name)}</div>` : ''}${e.reference ? `<div class="muted">${esc(e.reference)}</div>` : ''}</td>
        <td data-label="Paid by">${e.kind === 'TRANSFER' ? `${e.transferTo === 'BANK' ? 'Cash → Bank' : 'Bank → Cash'}` : esc(METHOD_LABELS[e.method] || e.method)}</td>
        <td data-label="Amount" class="num"><b class="${e.kind === 'INCOME' ? 'up' : ''}">${e.kind === 'EXPENSE' ? '−' : e.kind === 'INCOME' ? '+' : ''}${rupees(e.amount)}</b>${e.gstAmount ? `<div class="muted">incl. ${rupees(e.gstAmount)} GST</div>` : ''}</td>
        <td><div class="item-actions"><button class="small ghost" data-edit-entry="${e.id}">Edit</button><button class="small ghost" data-del-entry="${e.id}">Delete</button></div></td></tr>`).join('')}
      </tbody></table></div>` : empty('Nothing entered in this period. Add rent, gas, salaries and other running costs here. Ingredient bills go under Purchasing.', 'invoice')}`
  $('#add-exp2').onclick = () => entryForm({ kind: 'EXPENSE' }, settings)
  $('#add-inc').onclick = () => entryForm({ kind: 'INCOME' }, settings)
  $('#add-move').onclick = () => entryForm({ kind: 'TRANSFER' }, settings)
  $$('[data-edit-entry]').forEach((b) => (b.onclick = () => entryForm(m.entries.find((e) => e.id === b.dataset.editEntry), settings)))
  $$('[data-del-entry]').forEach((b) => (b.onclick = () => ask('Delete this entry?') && save(() => api(`/admin/money/${b.dataset.delEntry}`, { method: 'DELETE' }), 'Deleted')))
}

async function entryForm(e = {}, settings) {
  settings ||= await api('/admin/accounts/settings')
  const kind = e.kind || 'EXPENSE'
  if (kind === 'TRANSFER') {
    const v = await openForm(e.id ? 'Edit cash ↔ bank' : 'Move money between cash and bank', [
      { name: 'dir', label: 'What happened', type: 'select', value: e.transferTo === 'CASH' ? 'TO_CASH' : 'TO_BANK', options: [{ value: 'TO_BANK', label: 'Cash deposited in the bank' }, { value: 'TO_CASH', label: 'Cash withdrawn from the bank' }] },
      { name: 'amount', label: 'Amount (₹)', type: 'number', step: '0.01', min: 0.01, required: true, value: rupeeInput(e.amount), inputmode: 'decimal' },
      { name: 'date', label: 'Date', type: 'date', value: e.date || todayIST() },
      { name: 'description', label: 'Note (optional)', value: e.description },
    ])
    if (!v) return
    const body = { kind, amount: toPaise(v.amount), date: v.date, description: v.description, method: v.dir === 'TO_BANK' ? 'CASH' : 'BANK', transferTo: v.dir === 'TO_BANK' ? 'BANK' : 'CASH' }
    return save(() => api(e.id ? `/admin/money/${e.id}` : '/admin/money', { method: e.id ? 'PUT' : 'POST', body }))
  }
  const cats = kind === 'INCOME' ? settings.incomeCategories : settings.expenseCategories
  const v = await openForm(e.id ? 'Edit entry' : kind === 'INCOME' ? 'Money in (not from customers)' : 'Add expense', [
    { name: 'category', label: 'Category', value: e.category || '', list: cats, required: true, placeholder: kind === 'INCOME' ? 'e.g. Owner capital' : 'e.g. Fuel', help: `${settings.notInProfit.join(', ')} are kept out of profit and loss.` },
    { name: 'description', label: 'Details', value: e.description, placeholder: kind === 'INCOME' ? 'e.g. Dipak added money' : 'e.g. Firewood' },
    { name: 'amount', label: 'Amount (₹, including GST)', type: 'number', step: '0.01', min: 0.01, required: true, value: rupeeInput(e.amount), inputmode: 'decimal' },
    { name: 'gstAmount', label: 'GST included (₹, from the receipt)', type: 'number', step: '0.01', min: 0, value: rupeeInput(e.gstAmount) || '', inputmode: 'decimal', help: 'Leave empty if there was no GST bill.' },
    { name: 'method', label: kind === 'INCOME' ? 'Received by' : 'Paid by', type: 'select', value: e.method || 'UPI', options: METHODS },
    { name: 'date', label: 'Date', type: 'date', value: e.date || todayIST() },
    { name: 'reference', label: 'Receipt / reference (optional)', value: e.reference },
  ], e.id ? 'Save' : 'Add')
  if (!v) return
  const body = { kind, category: v.category, description: v.description, amount: toPaise(v.amount), gstAmount: v.gstAmount === '' ? 0 : toPaise(v.gstAmount), method: v.method, date: v.date, reference: v.reference }
  save(() => api(e.id ? `/admin/money/${e.id}` : '/admin/money', { method: e.id ? 'PUT' : 'POST', body }), e.id ? 'Saved' : 'Added')
}

// ---- Cash and bank books ----

const SOURCE = { customer: 'Customer', supplier: 'Supplier', expense: 'Expense', income: 'Money in', transfer: 'Transfer' }

async function bookTab(head, q, account) {
  const b = await api(`/admin/accounts/book?account=${account}&${q}`)
  view().innerHTML = `${head}
    <div class="stats">
      ${stat('Opening', signed(b.opening), esc(fmtDate(b.from)))}
      ${stat('Money in', rupees(b.totalIn))}
      ${stat('Money out', rupees(b.totalOut))}
      ${stat('Closing', signed(b.closing), esc(fmtDate(b.to)), 'hot')}
    </div>
    <p class="muted">${account === 'CASH' ? 'Cash payments from customers, and anything you paid in cash.' : 'UPI, online and bank payments from customers, and anything paid by UPI, bank transfer or card.'} Newest first.</p>
    ${b.lines.length ? `<div class="table-wrap stack"><table><thead><tr><th>Date</th><th>What</th><th>Who</th><th class="num">In</th><th class="num">Out</th><th class="num">Balance</th></tr></thead><tbody>
      ${b.lines.map((l) => `<tr><td data-label="Date">${esc(fmtDate(l.date))}</td><td data-label="What"><b>${esc(l.category)}</b><div class="muted">${esc(l.description)}</div></td>
        <td data-label="Who">${esc(l.party || SOURCE[l.source] || '')}</td><td data-label="In" class="num up">${l.moneyIn ? rupees(l.moneyIn) : ''}</td>
        <td data-label="Out" class="num">${l.moneyOut ? rupees(l.moneyOut) : ''}</td><td data-label="Balance" class="num"><b>${signed(l.balance)}</b></td></tr>`).join('')}
      </tbody></table></div>` : empty('No money moved in this period.', 'book')}`
}

// ---- Exports ----

function exportTab(head, r) {
  const files = [
    ['profit-and-loss', 'Profit and loss + GST summary', 'One sheet with the period’s totals.'],
    ['daybook', 'Day book (cash and bank)', 'Every rupee in and out, with the book it went through.'],
    ['purchases', 'Supplier bills', 'Each bill line with GST, for input credit.'],
    ['expenses', 'Expenses and other income', 'With GST included and category.'],
    ['payments', 'Customer payments', 'Each payment collected, by method.'],
    ['orders', 'Orders', 'Orders by delivery date, with discounts and amounts paid.'],
    ['stock', 'Stock valuation (today)', 'What’s in the kitchen and what it’s worth.'],
  ]
  view().innerHTML = `${head}
    <p class="muted">Spreadsheets (CSV) for ${esc(r.label)}. They open in Excel or Google Sheets.</p>
    <div class="list">${files.map(([f, title, sub]) => `<div class="item"><div class="item-top"><div><h3>${esc(title)}</h3><span class="item-sub">${esc(sub)}</span></div>
      <button class="small ghost" data-dl="${f}">${icon('download')} Download</button></div></div>`).join('')}</div>`
  $$('[data-dl]').forEach((b) => (b.onclick = () => download(`/admin/export/${b.dataset.dl}.csv?from=${r.from}&to=${r.to}`, `${b.dataset.dl}.csv`).catch((e) => toast(e.message))))
}

// ---- Settings ----

async function settingsForm() {
  const s = await api('/admin/accounts/settings')
  const v = await openForm('Accounts settings', [
    { type: 'note', label: 'Opening balances: the cash and bank money you had when you started using these books.' },
    { name: 'booksFrom', label: 'Books start on', type: 'date', value: s.booksFrom || todayIST().slice(0, 8) + '01' },
    { name: 'openingCash', label: 'Cash in hand on that day (₹)', type: 'number', step: '0.01', value: rupeeInput(s.openingCash), inputmode: 'decimal' },
    { name: 'openingBank', label: 'Bank balance on that day (₹)', type: 'number', step: '0.01', value: rupeeInput(s.openingBank), inputmode: 'decimal' },
    { name: 'claimInputGst', label: 'Claim input GST (take GST paid on bills off GST to pay)', type: 'checkbox', value: s.claimInputGst },
    { type: 'note', label: s.gst.registered ? `GSTIN ${s.gst.gstin}, ${s.gst.rate}% on sales (from Invoice settings).` : 'No GSTIN yet: add it under Invoice settings to work out GST.' },
  ])
  if (!v) return
  save(() => api('/admin/accounts/settings', { method: 'PUT', body: { booksFrom: v.booksFrom || null, openingCash: toPaise(v.openingCash || 0), openingBank: toPaise(v.openingBank || 0), claimInputGst: v.claimInputGst } }))
}
