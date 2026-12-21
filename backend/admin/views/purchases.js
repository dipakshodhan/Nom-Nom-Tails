// Purchasing: suppliers, purchase orders, supplier bills (which add to stock), payments to suppliers
// and what's owed.
import { $, $$, api, ask, contactButtons, empty, esc, fmtDate, icon, openForm, pageHead, plural, refresh, rupees, save, stat, toPaise, todayIST, view, waLink } from '../lib.js'
import { METHOD_LABELS, METHODS, openDialog, qtyText, rupeeInput, tabs } from './books-lib.js'

let tab = 'bills'
let show = 'open'

export async function purchases() {
  if (tab === 'suppliers') return suppliersTab()
  if (tab === 'owed') return owedTab()
  const [list, pay] = await Promise.all([api('/admin/purchases'), api('/admin/payables')])
  const month = todayIST().slice(0, 7)
  const orders = list.filter((p) => p.status === 'ORDERED')
  const bills = list.filter((p) => p.status === 'RECEIVED')
  const shown = show === 'open' ? [...orders, ...bills.filter((b) => b.due > 0)] : show === 'orders' ? orders : list
  view().innerHTML = `${head()}${tabBar(pay)}
    <div class="stats">
      ${stat('You owe suppliers', rupees(pay.totalOwed), pay.overdue ? `${rupees(pay.overdue)} overdue` : 'nothing overdue', pay.overdue ? 'warn' : 'hot')}
      ${stat('Bought this month', rupees(bills.filter((b) => String(b.billDate).startsWith(month)).reduce((n, b) => n + b.total, 0)), plural(bills.filter((b) => String(b.billDate).startsWith(month)).length, 'bill'))}
      ${stat('Orders on the way', orders.length, orders.length ? rupees(orders.reduce((n, o) => n + o.total, 0)) : '')}
    </div>
    <div class="chips">
      <button class="chip ${show === 'open' ? 'on' : ''}" data-show="open">To do <b>${orders.length + bills.filter((b) => b.due > 0).length}</b></button>
      <button class="chip ${show === 'orders' ? 'on' : ''}" data-show="orders">Orders not here yet <b>${orders.length}</b></button>
      <button class="chip ${show === 'all' ? 'on' : ''}" data-show="all">Everything</button>
    </div>
    <div class="list">${shown.map(purchaseCard).join('') || empty(show === 'open' ? 'Nothing to do: every bill is paid and nothing is on order.' : 'No purchases yet.', 'invoice')}</div>`
  bindCommon()
  $$('[data-show]').forEach((b) => (b.onclick = () => { show = b.dataset.show; refresh() }))
  bindPurchaseActions(list)
}

function head() {
  return pageHead('Purchasing', 'Orders to suppliers, their bills, and what you owe.', `<button class="ghost" id="new-po">${icon('plus')} Purchase order</button><button id="new-bill">${icon('plus')} Enter a bill</button>`)
}
function tabBar(pay) {
  return tabs([['bills', 'Orders & bills'], ['owed', 'What you owe', pay?.bills?.length ? String(pay.bills.length) : ''], ['suppliers', 'Suppliers']], tab)
}
function bindCommon() {
  $$('[data-tab]').forEach((b) => (b.onclick = () => { tab = b.dataset.tab; refresh() }))
  $('#new-po').onclick = () => openPurchase({ status: 'ORDERED' })
  $('#new-bill').onclick = () => openPurchase({ status: 'RECEIVED' })
}

const PAY_PILL = { PAID: '<span class="pill on">Paid</span>', PART_PAID: '<span class="pill s-partial">Part paid</span>', UNPAID: '<span class="pill s-unsettled">Unpaid</span>' }

function purchaseCard(p) {
  const statusPill = p.status === 'ORDERED' ? '<span class="pill s-confirmed">On order</span>' : p.status === 'CANCELLED' ? '<span class="pill off">Cancelled</span>' : PAY_PILL[p.payStatus]
  return `<div class="item ${p.status === 'CANCELLED' ? 'done' : ''}"><div class="item-top"><div>
      <h3>${esc(p.supplier.name)} ${statusPill} ${p.overdue ? '<span class="pill warn">Overdue</span>' : ''}</h3>
      <div class="item-sub">${esc(p.number)}${p.billNo ? ` · bill ${esc(p.billNo)}` : ''} · ${p.status === 'ORDERED' ? `ordered ${esc(fmtDate(p.orderDate))}` : p.billDate ? esc(fmtDate(p.billDate)) : ''}${p.dueDate && p.due > 0 ? ` · due ${esc(fmtDate(p.dueDate))}` : ''}</div>
      <div class="item-sub">${esc(p.summary)}</div></div>
      <div style="text-align:right"><div class="amount">${rupees(p.total)}</div>${p.status === 'RECEIVED' && p.due > 0 && p.paid > 0 ? `<span class="muted">${rupees(p.due)} left</span>` : p.gstAmount ? `<span class="muted">incl. ${rupees(p.gstAmount)} GST</span>` : ''}</div></div>
    <div class="item-actions">
      ${p.status === 'ORDERED' ? `<button class="small primary" data-receive="${p.id}">${icon('check')} Goods arrived</button>` : ''}
      ${p.status === 'RECEIVED' && p.due > 0 ? `<button class="small primary" data-pay-bill="${p.id}">${icon('rupee')} Pay</button>` : ''}
      ${p.status !== 'CANCELLED' ? `<button class="small ghost" data-edit-po="${p.id}">Open</button>` : ''}
      ${p.status === 'ORDERED' && p.supplier.phone ? `<button class="small ghost" data-wa="${p.id}">${icon('message')} Send on WhatsApp</button>` : ''}
      ${p.status === 'ORDERED' ? `<button class="small ghost" data-cancel="${p.id}">Cancel order</button>` : ''}
    </div></div>`
}

function bindPurchaseActions(list) {
  const byId = (id) => list.find((p) => p.id === id)
  $$('[data-receive]').forEach((b) => (b.onclick = async () => openPurchase({ ...(await api(`/admin/purchases/${b.dataset.receive}`)), status: 'RECEIVED', receiving: true })))
  $$('[data-edit-po]').forEach((b) => (b.onclick = async () => openPurchase(await api(`/admin/purchases/${b.dataset.editPo}`))))
  $$('[data-pay-bill]').forEach((b) => (b.onclick = () => { const p = byId(b.dataset.payBill); payForm(p.supplier, list.filter((x) => x.supplier.id === p.supplier.id && x.due > 0), p) }))
  $$('[data-cancel]').forEach((b) => (b.onclick = () => ask('Cancel this purchase order?') && save(() => api(`/admin/purchases/${b.dataset.cancel}/cancel`, { method: 'POST' }), 'Order cancelled')))
  $$('[data-wa]').forEach((b) => (b.onclick = async () => {
    const p = await api(`/admin/purchases/${b.dataset.wa}`)
    const text = `Hello ${p.supplier.name}, order ${p.number} from Nom Nom Tails:\n${p.lines.map((l) => `• ${l.description}: ${qtyText(l.qty, l.unit)}`).join('\n')}${p.notes ? `\n${p.notes}` : ''}\nPlease confirm. Thank you!`
    window.open(waLink(p.supplier.phone, text), '_blank', 'noopener')
  }))
}

// ---- New / edit purchase (order or bill) ----

/** Opens the purchase editor. p: an existing purchase, or a draft { status, supplierId?, lines? }. */
export async function openPurchase(p = {}) {
  const [suppliers, stock] = await Promise.all([api('/admin/suppliers'), api('/admin/stock')])
  const items = stock.items.filter((i) => i.isActive)
  const editing = !!p.id
  let status = p.status || 'RECEIVED'
  const supplierId = p.supplier?.id || p.supplierId || ''
  const activeSuppliers = suppliers.filter((s) => s.isActive || s.id === supplierId)
  const lineRow = (l = {}) => `<div class="po-line">
    <label>Item<select name="item"><option value="">Other (describe)</option>${items.map((i) => `<option value="${i.id}" data-unit="${i.unit}" data-price="${i.lastPrice ?? ''}" data-gst="${i.gstRate}" ${i.id === l.itemId ? 'selected' : ''}>${esc(i.name)}</option>`).join('')}</select></label>
    <label>Description<input name="description" value="${esc(l.itemId ? '' : l.description || '')}" placeholder="${l.itemId ? 'Same as item' : 'e.g. Gas cylinder'}"></label>
    <label><span>Qty <span data-unit-label>${esc(items.find((i) => i.id === l.itemId)?.unit || l.unit || '')}</span></span><input name="qty" type="number" step="0.001" min="0" inputmode="decimal" value="${l.qty ?? ''}" required></label>
    <label>Rate ₹ (before GST)<input name="price" type="number" step="0.01" min="0" inputmode="decimal" value="${rupeeInput(l.unitPrice)}" required></label>
    <label>GST %<input name="gst" type="number" step="0.01" min="0" max="40" inputmode="decimal" value="${l.gstRate ?? 0}"></label>
    <div class="po-amt"><b data-amt></b><button type="button" class="icon-btn" data-rm aria-label="Remove line">${icon('x')}</button></div></div>`
  const body = `
    <div class="chips" role="radiogroup"><button type="button" class="chip" data-st="ORDERED">Purchase order (not here yet)</button><button type="button" class="chip" data-st="RECEIVED">Bill (goods arrived)</button></div>
    <div class="grid-2" style="gap:10px">
      <label>Supplier<select name="supplierId" required><option value="">Choose…</option>${activeSuppliers.map((s) => `<option value="${s.id}" ${s.id === supplierId ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}<option value="__new">+ New supplier…</option></select></label>
      <label data-bill>Supplier’s bill number<input name="billNo" value="${esc(p.billNo || '')}" placeholder="optional"></label>
      <label data-bill>Bill date<input name="billDate" type="date" value="${p.billDate || todayIST()}"></label>
      <label data-bill>Pay by (optional)<input name="dueDate" type="date" value="${p.dueDate || ''}"></label>
    </div>
    <div id="po-lines">${(p.lines?.length ? p.lines : [{}]).map(lineRow).join('')}</div>
    <button type="button" class="ghost small" id="add-line">${icon('plus')} Add line</button>
    <label>Notes<textarea name="notes" placeholder="optional">${esc(p.notes || '')}</textarea></label>
    <div class="po-total"><span class="muted" id="po-sub"></span><b id="po-total"></b></div>
    <p class="muted" data-bill-note style="margin:0">Lines linked to a stock item are added to stock on the bill date.</p>`
  const title = editing ? `${p.number} · ${p.supplier.name}` : status === 'ORDERED' ? 'New purchase order' : 'Enter a supplier bill'
  const del = editing ? `<button type="button" class="ghost danger-text" id="del-po">Delete</button>` : ''
  openDialog(title, body, {
    wide: true,
    submitLabel: p.receiving ? 'Save bill and add to stock' : editing ? 'Save' : status === 'ORDERED' ? 'Create order' : 'Save bill',
    extraButtons: del,
    successMsg: p.receiving ? 'Bill saved and stock added' : 'Saved',
    onOpen: (form) => {
      const setStatus = (s) => {
        if (editing && p.status === 'RECEIVED' && s === 'ORDERED') return
        status = s
        $$('[data-st]', form).forEach((c) => c.classList.toggle('on', c.dataset.st === s))
        $$('[data-bill], [data-bill-note]', form).forEach((el) => (el.hidden = s !== 'RECEIVED'))
      }
      setStatus(status)
      $$('[data-st]', form).forEach((c) => (c.onclick = () => setStatus(c.dataset.st)))
      const recalc = () => {
        let sub = 0
        let gst = 0
        $$('.po-line', form).forEach((row) => {
          const amt = Math.round(Number(row.querySelector('[name=qty]').value || 0) * toPaise(row.querySelector('[name=price]').value || 0))
          const g = Math.round((amt * Number(row.querySelector('[name=gst]').value || 0)) / 100)
          sub += amt
          gst += g
          row.querySelector('[data-amt]').textContent = rupees(amt + g)
        })
        $('#po-sub', form).textContent = gst ? `${rupees(sub)} + ${rupees(gst)} GST` : ''
        $('#po-total', form).textContent = `Total ${rupees(sub + gst)}`
      }
      form.addEventListener('input', recalc)
      form.addEventListener('change', async (e) => {
        if (e.target.name === 'item') {
          const row = e.target.closest('.po-line')
          const opt = e.target.selectedOptions[0]
          row.querySelector('[data-unit-label]').textContent = opt.dataset.unit || ''
          row.querySelector('[name=description]').placeholder = opt.value ? 'Same as item' : 'e.g. Gas cylinder'
          if (opt.value && !row.querySelector('[name=price]').value && opt.dataset.price) row.querySelector('[name=price]').value = Number(opt.dataset.price) / 100
          if (opt.value) row.querySelector('[name=gst]').value = opt.dataset.gst || 0
          recalc()
        }
        if (e.target.name === 'supplierId' && e.target.value === '__new') {
          const name = window.prompt('New supplier’s name')
          if (!name) { e.target.value = ''; return }
          try {
            const s = await api('/admin/suppliers', { method: 'POST', body: { name } })
            e.target.insertAdjacentHTML('afterbegin', `<option value="${s.id}">${esc(s.name)}</option>`)
            e.target.value = s.id
          } catch (err) { $('#dialog-error').textContent = err.message; e.target.value = '' }
        }
      })
      $('#add-line', form).onclick = () => { $('#po-lines', form).insertAdjacentHTML('beforeend', lineRow()); recalc() }
      form.addEventListener('click', (e) => { if (e.target.closest('[data-rm]') && $$('.po-line', form).length > 1) { e.target.closest('.po-line').remove(); recalc() } })
      $('#del-po', form) && ($('#del-po', form).onclick = () => {
        if (!ask(p.status === 'RECEIVED' ? 'Delete this bill? The stock it added is taken out again.' : 'Delete this purchase order?')) return
        api(`/admin/purchases/${p.id}`, { method: 'DELETE' }).then(() => { $('#dialog').close(); refresh() }).catch((err) => ($('#dialog-error').textContent = err.message))
      })
      recalc()
    },
    onSubmit: (form) => {
      const v = (n) => form.querySelector(`[name=${n}]`).value
      const lines = $$('.po-line', form).map((row) => ({
        itemId: row.querySelector('[name=item]').value || null,
        description: row.querySelector('[name=description]').value,
        qty: Number(row.querySelector('[name=qty]').value),
        unitPrice: toPaise(row.querySelector('[name=price]').value),
        gstRate: Number(row.querySelector('[name=gst]').value || 0),
      }))
      const body = { supplierId: v('supplierId'), status, billNo: v('billNo'), billDate: status === 'RECEIVED' ? v('billDate') || null : null, dueDate: status === 'RECEIVED' ? v('dueDate') || null : null, notes: v('notes'), lines }
      if (!body.supplierId || body.supplierId === '__new') throw new Error('Choose a supplier')
      return api(editing ? `/admin/purchases/${p.id}` : '/admin/purchases', { method: editing ? 'PUT' : 'POST', body })
    },
  })
}

// ---- Paying suppliers ----

function payForm(supplier, openBills, bill = null) {
  const owed = openBills.reduce((n, b) => n + b.due, 0)
  openForm(`Pay ${supplier.name}`, [
    { name: 'purchaseId', label: 'For', type: 'select', value: bill?.id || '', options: [...openBills.map((b) => ({ value: b.id, label: `${b.number}${b.billNo ? ` (bill ${b.billNo})` : ''}: ${rupees(b.due)} left` })), { value: '', label: 'On account (oldest bills first)' }] },
    { name: 'amount', label: 'Amount paid (₹)', type: 'number', step: '0.01', min: 0.01, required: true, value: rupeeInput(bill ? bill.due : owed), inputmode: 'decimal' },
    { name: 'method', label: 'Paid by', type: 'select', value: 'UPI', options: METHODS },
    { name: 'paidOn', label: 'Date', type: 'date', value: todayIST() },
    { name: 'reference', label: 'UPI / bank reference (optional)' },
    { name: 'note', label: 'Note (optional)' },
  ], 'Record payment').then((v) => v && save(() => api('/admin/supplier-payments', { method: 'POST', body: { supplierId: supplier.id, purchaseId: v.purchaseId || null, amount: toPaise(v.amount), method: v.method, paidOn: v.paidOn, reference: v.reference, note: v.note } }), 'Payment recorded'))
}

async function owedTab() {
  const [pay, payments] = await Promise.all([api('/admin/payables'), api('/admin/supplier-payments')])
  view().innerHTML = `${head()}${tabBar(pay)}
    <div class="stats">
      ${stat('You owe', rupees(pay.totalOwed), plural(pay.suppliers.filter((s) => s.owed > 0).length, 'supplier'), 'hot')}
      ${stat('Overdue', rupees(pay.overdue), '', pay.overdue ? 'warn' : '')}
    </div>
    <div class="list">${pay.suppliers.filter((s) => s.owed > 0).map((s) => {
      const bills = pay.bills.filter((b) => b.supplier.id === s.id)
      return `<div class="item"><div class="item-top"><div><h3>${esc(s.name)} ${bills.some((b) => b.overdue) ? '<span class="pill warn">Overdue</span>' : ''}</h3>
        <span class="item-sub">${bills.map((b) => `${esc(b.number)}: ${rupees(b.due)}${b.dueDate ? ` due ${esc(fmtDate(b.dueDate))}` : ''}`).join(' · ')}</span></div>
        <div class="amount">${rupees(s.owed)}</div></div>
        <div class="item-actions"><button class="small primary" data-pay-sup="${s.id}">${icon('rupee')} Pay</button>${contactButtons(s.phone, `Hello ${s.name}, this is Nom Nom Tails about our account.`)}</div></div>`
    }).join('') || empty('You don’t owe any supplier', 'check')}</div>
    ${pay.suppliers.some((s) => s.owed < 0) ? `<p class="muted">Paid in advance: ${pay.suppliers.filter((s) => s.owed < 0).map((s) => `${esc(s.name)} ${rupees(-s.owed)}`).join(', ')}</p>` : ''}
    <div class="section-title"><h2>Payments to suppliers</h2><span class="muted">${plural(payments.length, 'payment')}</span></div>
    ${payments.length ? `<div class="table-wrap stack"><table><thead><tr><th>Date</th><th>Supplier</th><th>For</th><th>Paid by</th><th class="num">Amount</th><th></th></tr></thead><tbody>
      ${payments.map((p) => `<tr><td data-label="Date">${esc(fmtDate(p.paidOn))}</td><td data-label="Supplier"><b>${esc(p.supplier)}</b></td>
        <td data-label="For">${esc(p.purchaseNumber || 'On account')}${p.reference ? `<div class="muted">${esc(p.reference)}</div>` : ''}</td><td data-label="Paid by">${esc(METHOD_LABELS[p.method] || p.method)}</td>
        <td data-label="Amount" class="num"><b>${rupees(p.amount)}</b></td><td><button class="small ghost" data-del-pay="${p.id}">Delete</button></td></tr>`).join('')}
      </tbody></table></div>` : empty('No supplier payments yet.', 'rupee')}`
  bindCommon()
  $$('[data-pay-sup]').forEach((b) => (b.onclick = () => { const s = pay.suppliers.find((x) => x.id === b.dataset.paySup); payForm(s, pay.bills.filter((x) => x.supplier.id === s.id)) }))
  $$('[data-del-pay]').forEach((b) => (b.onclick = () => ask('Delete this payment?') && save(() => api(`/admin/supplier-payments/${b.dataset.delPay}`, { method: 'DELETE' }), 'Payment deleted')))
}

// ---- Suppliers ----

async function suppliersTab() {
  const list = await api('/admin/suppliers')
  view().innerHTML = `${head()}${tabBar()}
    <div class="toolbar"><button id="add-sup">${icon('plus')} Add supplier</button></div>
    <div class="list">${list.map((s) => `<div class="item ${s.isActive ? '' : 'done'}"><div class="item-top"><div><h3>${esc(s.name)} ${s.isActive ? '' : '<span class="pill off">Off</span>'}</h3>
      <span class="item-sub">${[s.phone, s.gstin && `GSTIN ${s.gstin}`, s.address].filter(Boolean).map(esc).join(' · ') || 'No details yet'}</span>
      <span class="item-sub">${s.lastBill ? `Last bill ${esc(fmtDate(s.lastBill))} · ` : ''}${rupees(s.billed)} billed${s.openOrders ? ` · ${plural(s.openOrders, 'order')} on the way` : ''}</span></div>
      <div style="text-align:right">${s.owed > 0 ? `<div class="amount">${rupees(s.owed)}</div><span class="muted">owed</span>` : ''}</div></div>
      <div class="item-actions"><button class="small ghost" data-edit-sup="${s.id}">Edit</button>${s.phone ? contactButtons(s.phone, `Hello ${s.name}, this is Nom Nom Tails.`) : ''}</div></div>`).join('') || empty('Add the shops and wholesalers you buy from.', 'cart')}</div>`
  bindCommon()
  const form = (s = {}) => openForm(s.id ? `Edit ${s.name}` : 'Add supplier', [
    { name: 'name', label: 'Name', value: s.name, required: true },
    { name: 'phone', label: 'Phone (for WhatsApp orders)', value: s.phone, inputmode: 'tel' },
    { name: 'gstin', label: 'GSTIN (optional)', value: s.gstin, placeholder: '29ABCDE1234F1Z5' },
    { name: 'address', label: 'Address', type: 'textarea', value: s.address },
    { name: 'notes', label: 'Notes', type: 'textarea', value: s.notes, placeholder: 'e.g. delivers Mon/Thu, 7 days credit' },
    ...(s.id ? [{ name: 'isActive', label: 'Still buying from them', type: 'checkbox', value: s.isActive }] : []),
  ]).then((v) => v && save(() => api(s.id ? `/admin/suppliers/${s.id}` : '/admin/suppliers', { method: s.id ? 'PATCH' : 'POST', body: { ...v, phone: v.phone || null, gstin: v.gstin || null } })))
  $('#add-sup').onclick = () => form()
  $$('[data-edit-sup]').forEach((b) => (b.onclick = () => form(list.find((s) => s.id === b.dataset.editSup))))
}
