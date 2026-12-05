// Invoices: make an order's GST invoice, send it to the customer on WhatsApp, confirm once paid.
// Invoice settings (owner only): business details, GSTIN, UPI ID, logo, colours, notes and terms.
import { $, api, esc, fieldHtml, fmtDate, getToken, icon, isOwner, pageHead, refresh, rupees, toast, view, waLink } from '../lib.js'

// ---- One order's invoice ----

const dialog = () => $('#dialog')

/** What the invoice panel needs to know about an order or a meal plan. */
function orderTarget(order) {
  return {
    base: `/admin/orders/${order.id}`,
    name: order.customer.name,
    canConfirm: order.status !== 'CANCELLED',
    paidLabel: 'Payment received · confirm order',
    paidQuestion: `Mark ${rupees(order.settlement.totalAmount)} received by UPI and confirm the order? The customer is told it's confirmed.`,
    paidToast: 'Paid and confirmed, customer notified',
    onPaid: () => confirmPaid(order),
  }
}

function planTarget(plan) {
  return {
    base: `/admin/subscriptions/${plan.id}`,
    name: plan.customer.name,
    canConfirm: plan.status === 'PENDING',
    paidLabel: 'Payment received · start plan',
    paidQuestion: `Mark ${rupees(plan.price)} received by UPI and start this plan? The customer is told it's confirmed.`,
    paidToast: 'Paid and started, customer notified',
    onPaid: () => startPlan(plan),
  }
}

/** Opens the invoice panel for an order: create, send on WhatsApp, share the PDF, confirm payment. */
export const openInvoice = (order) => openFor(orderTarget(order))

/** The same for a new meal plan ({ id, customer, price, status, settlement }): send the invoice, then start it once paid. */
export const openPlanInvoice = (plan) => openFor(planTarget(plan))

async function openFor(target) {
  let inv
  try {
    inv = await api(`${target.base}/invoice`, { method: 'POST' })
  } catch (err) {
    toast(err.message)
    return
  }
  showInvoice(target, inv)
}

function showInvoice(target, inv) {
  const form = $('#dialog-form')
  const paid = inv.due === 0
  const wa = waLink(inv.phone, inv.whatsappText)
  const fileName = `${inv.number.replace(/[^A-Za-z0-9-]+/g, '-')}.pdf`
  // Phones (and Windows/Mac browsers with a share sheet) can attach the PDF itself to a WhatsApp chat.
  const canShare = !!navigator.canShare && !!window.File && navigator.canShare({ files: [new File([''], fileName, { type: 'application/pdf' })] })
  const gst = inv.gst
  form.innerHTML = `<div class="dialog-head"><h3>Invoice ${esc(inv.number)}</h3><button value="cancel" class="icon-btn" formnovalidate aria-label="Close">${icon('x')}</button></div>
    <div class="dialog-body">
      <dl class="kv">
        <dt class="muted">Customer</dt><dd>${esc(target.name)}${inv.phone ? ` · ${esc(inv.phone)}` : ''}</dd>
        <dt class="muted">Total</dt><dd><b>${rupees(inv.total)}</b>${gst ? ` <span class="muted">incl. GST ${rupees(gst.cgst + gst.sgst + gst.igst)}</span>` : ''}</dd>
        <dt class="muted">Status</dt><dd>${paid ? '<span class="pill s-settled">Paid</span>' : `<span class="pill s-unsettled">${rupees(inv.due)} due</span>`}${inv.sentAt ? ` <span class="muted">sent ${esc(fmtDate(inv.sentAt))}</span>` : ''}</dd>
      </dl>
      ${!gst ? `<p class="callout">${icon('alert')} <span>No GST is shown because your GSTIN is empty.${isOwner() ? ' Add it in <a href="#/invoice-settings">Invoice settings</a>.' : ''}</span></p>` : ''}
      ${!inv.upiId && !paid ? `<p class="callout">${icon('alert')} <span>No UPI QR code yet: add your UPI ID${isOwner() ? ' in <a href="#/invoice-settings">Invoice settings</a>' : ' (ask the owner)'}.</span></p>` : ''}
      <div class="invoice-actions">
        ${canShare ? `<button type="button" id="inv-share" disabled>${icon('share')} <span>Preparing PDF…</span></button>` : ''}
        ${wa ? `<a class="btn ${canShare ? 'ghost' : ''}" id="inv-wa" href="${wa}" target="_blank" rel="noopener">${icon('message')} WhatsApp message + link</a>` : '<span class="muted">No phone number saved for this customer. Use Send PDF or Copy message.</span>'}
        <a class="btn ghost" id="inv-download" href="${esc(pdfPath(inv.url))}" download="${esc(fileName)}">${icon('download')} Download PDF</a>
        <a class="btn ghost" href="${esc(pdfPath(inv.url))}" target="_blank" rel="noopener">${icon('printer')} Open</a>
        <button type="button" class="ghost" id="inv-copy">Copy message</button>
      </div>
      <p class="muted" style="margin:0">${canShare
        ? '“Send PDF on WhatsApp” attaches the invoice PDF with the payment message: pick WhatsApp, then the customer. “WhatsApp message + link” opens their chat with the message and a link to the PDF typed in.'
        : 'This device can’t attach files from the browser. Tap “WhatsApp message + link” to open the customer’s chat with the invoice link and UPI details typed in, or download the PDF and attach it in WhatsApp.'}</p>
      ${!paid && target.canConfirm ? `<button type="button" id="inv-paid" class="confirm-paid">${icon('check')} ${esc(target.paidLabel)}</button>` : ''}
      <button type="button" class="ghost small" id="inv-refresh">Refresh invoice</button>
      <span class="help muted">Refresh after changing the order or your invoice settings. The invoice number stays the same.</span>
    </div>
    <div class="dialog-actions"><button value="cancel" class="ghost" formnovalidate>Close</button></div>`
  if (!dialog().open) dialog().showModal()

  const markSent = () => api(`${target.base}/invoice/sent`, { method: 'POST' }).catch(() => {})
  $('#inv-wa')?.addEventListener('click', markSent)
  $('#inv-copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(`${inv.whatsappText}`)
      toast('Message with link copied')
    } catch {
      toast(inv.url)
    }
  }
  // Fetch the PDF as soon as the panel opens: the share sheet only opens straight from a tap,
  // and waiting for the download inside the tap made phones refuse it.
  let file = null
  const share = $('#inv-share')
  if (share) {
    loadPdf(inv.url, fileName)
      .then((f) => {
        file = f
        share.disabled = false
        share.querySelector('span').textContent = 'Send PDF on WhatsApp'
      })
      .catch((err) => {
        share.querySelector('span').textContent = 'PDF not ready'
        toast(err.message)
      })
    share.addEventListener('click', async () => {
      if (!file) return
      try {
        try {
          await navigator.share({ files: [file], text: inv.whatsappText })
        } catch (err) {
          // Some apps take a file or text, not both: send the PDF alone and copy the message to paste.
          if (err?.name !== 'TypeError' && err?.name !== 'DataError') throw err
          await navigator.clipboard?.writeText(inv.whatsappText).catch(() => {})
          await navigator.share({ files: [file] })
          toast('PDF shared. The message is copied: paste it in the chat.')
        }
        markSent()
      } catch (err) {
        if (err?.name === 'AbortError') return
        toast(err?.name === 'NotAllowedError' ? 'Your phone blocked sharing. Tap the button again.' : err.message || 'Could not share')
      }
    })
  }
  $('#inv-download').addEventListener('click', markSent)
  $('#inv-refresh').onclick = async () => {
    try {
      showInvoice(target, await api(`${target.base}/invoice`, { method: 'POST' }))
      toast('Invoice refreshed')
    } catch (err) {
      toast(err.message)
    }
  }
  $('#inv-paid')?.addEventListener('click', async () => {
    if (!confirm(target.paidQuestion)) return
    try {
      await target.onPaid()
      dialog().close()
      toast(target.paidToast)
      refresh()
    } catch (err) {
      toast(err.message)
    }
  })
}

/** The PDF's address on this server. Same-origin, so the app can fetch it whatever PUBLIC_URL says. */
function pdfPath(url) {
  try {
    return new URL(url).pathname
  } catch {
    return url
  }
}

async function loadPdf(url, name) {
  const res = await fetch(pdfPath(url), { cache: 'no-store' })
  if (!res.ok) throw new Error(`Couldn't load the invoice PDF (${res.status}). Tap Refresh invoice and try again.`)
  const blob = await res.blob()
  return new File([blob], name, { type: 'application/pdf' })
}

/** Records the full amount as received by UPI and moves a new order to Confirmed. */
export function confirmPaid(order, method = 'UPI') {
  const body = { paidAmount: order.settlement.totalAmount, paymentMethod: order.settlement.method || method }
  if (order.status === 'PENDING') body.status = 'CONFIRMED'
  return api(`/admin/orders/${order.id}`, { method: 'PATCH', body })
}

/** Records a new plan's full price as received and starts it (moved to tomorrow if paid after its start day). */
export function startPlan(plan, method = 'UPI') {
  return api(`/admin/subscriptions/${plan.id}`, { method: 'PATCH', body: { status: 'ACTIVE', paidAmount: plan.price, paymentMethod: plan.settlement?.method || method } })
}

// ---- Invoice settings page (owner only) ----

const FIELDS = (s) => [
  { section: 'Business' },
  { name: 'businessName', label: 'Business name (big, at the top)', value: s.businessName, required: true },
  { name: 'legalName', label: 'Registered / legal name (if different)', value: s.legalName },
  { name: 'address', label: 'Address', type: 'textarea', value: s.address },
  { name: 'state', label: 'State', value: s.state, help: 'Orders delivered in this state get CGST + SGST; other states get IGST.' },
  { name: 'phone', label: 'Phone', value: s.phone, inputmode: 'tel' },
  { name: 'email', label: 'Email', value: s.email, type: 'email' },
  { name: 'website', label: 'Website', value: s.website },
  { section: 'Website contact & policies' },
  { name: 'supportHours', label: 'Support hours', value: s.supportHours, placeholder: 'Every day, 8 am to 8 pm', help: 'Shown on the Contact page with the phone and email above.' },
  { name: 'grievanceOfficer', label: 'Grievance officer (name)', value: s.grievanceOfficer, help: 'Person who handles complaints. Shown on the Contact page; payment gateways ask for it.' },
  { section: 'GST' },
  { name: 'gstin', label: 'GSTIN', value: s.gstin, placeholder: '29ABCDE1234F1Z5', help: 'Leave empty if not registered: invoices then show no GST and are titled “Invoice”.' },
  { name: 'gstRate', label: 'GST rate (%)', type: 'number', step: '0.01', value: s.gstRate, inputmode: 'decimal', help: 'Your prices already include GST. The invoice splits it out of the total.' },
  { name: 'hsnCode', label: 'HSN / SAC code', value: s.hsnCode, help: 'Printed on each line. Ask your accountant which code applies.' },
  { section: 'Payment' },
  { name: 'upiId', label: 'UPI ID (for the QR code)', value: s.upiId, placeholder: 'nomnomtails@okhdfcbank' },
  { name: 'upiName', label: 'Name shown in the UPI app', value: s.upiName },
  { section: 'Look' },
  { name: 'logoUrl', label: 'Logo (PNG or JPG)', type: 'image', value: s.logoUrl },
  { name: 'accentColor', label: 'Accent colour', type: 'color', value: s.accentColor },
  { name: 'prefix', label: 'Invoice number prefix', value: s.prefix, help: 'Numbers look like PREFIX/2026-27/0001 and restart each April.' },
  { section: 'Text' },
  { name: 'notes', label: 'Note to the customer', type: 'textarea', value: s.notes },
  { name: 'terms', label: 'Terms', type: 'textarea', value: s.terms },
  { name: 'signatory', label: 'Signature line', value: s.signatory, help: 'Printed under “For <business name>”. Leave empty to hide.' },
]

export async function invoiceSettings() {
  const s = await api('/admin/invoice-settings')
  const fields = FIELDS(s)
  view().innerHTML = `${pageHead('Invoice settings', 'What every invoice shows. Changes apply to new and refreshed invoices.', `<button class="ghost" id="preview">${icon('printer')} Preview PDF</button>`)}
    <form id="inv-form" class="card settings-form">
      ${fields.map((f) => (f.section ? `<h2 class="form-section">${esc(f.section)}</h2>` : fieldHtml(f))).join('')}
      ${s.logoUrl ? `<img class="logo-preview" src="${esc(s.logoUrl)}" alt="Current logo">` : '<p class="muted">No logo uploaded: the Nom Nom Tails icon is used.</p>'}
      <p class="error" id="inv-error"></p>
      <div class="actions"><button type="submit">Save settings</button></div>
    </form>`
  const form = $('#inv-form')
  const values = () => {
    const v = {}
    for (const f of fields) if (f.name) v[f.name] = form.querySelector(`[name="${f.name}"]`).value
    return { ...v, gstRate: Number(v.gstRate || 0) }
  }
  form.querySelector('input[type=file]').addEventListener('change', async (e) => {
    const file = e.target.files[0]
    if (!file) return
    if (!/^image\/(png|jpeg)$/.test(file.type)) return toast('Use a PNG or JPG logo, so it shows in the PDF.')
    const fd = new FormData()
    fd.append('file', file)
    try {
      form.querySelector('[name="logoUrl"]').value = (await api('/admin/uploads', { method: 'POST', form: fd })).url
      toast('Logo uploaded. Save to use it.')
    } catch (err) {
      toast(err.message)
    }
  })
  form.onsubmit = async (e) => {
    e.preventDefault()
    $('#inv-error').textContent = ''
    try {
      await api('/admin/invoice-settings', { method: 'PUT', body: values() })
      toast('Invoice settings saved')
      refresh()
    } catch (err) {
      $('#inv-error').textContent = err.message
    }
  }
  $('#preview').onclick = async () => {
    // Save first, so the preview shows what's on screen.
    const w = window.open('', '_blank')
    try {
      await api('/admin/invoice-settings', { method: 'PUT', body: values() })
      const res = await fetch('/api/admin/invoice-settings/preview.pdf', { headers: { Authorization: `Bearer ${getToken()}` } })
      if (!res.ok) throw new Error(`Preview failed (${res.status})`)
      const url = URL.createObjectURL(await res.blob())
      if (w) w.location = url
      else window.location.href = url
    } catch (err) {
      w?.close()
      $('#inv-error').textContent = err.message
    }
  }
}
