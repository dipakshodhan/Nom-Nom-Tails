// Online payments (super admin only): payment gateway keys, on/off, and recent online payments.
// While switched off, customers pay from the WhatsApp invoice (UPI) and the owner confirms by hand.
import { $, api, empty, esc, fieldHtml, fmtTime, icon, pageHead, refresh, rupees, toast, view } from '../lib.js'

const STATUS = { CREATED: ['Started', 's-pending'], PAID: ['Paid', 's-settled'], FAILED: ['Failed', 's-cancelled'] }

export async function gateway() {
  const s = await api('/admin/payment-gateway')
  const secretHelp = (set, env) => (env ? 'Set on the server (environment), not changeable here.' : set ? 'Saved. Leave empty to keep it, or type a new one to replace it.' : 'Not set yet.')
  view().innerHTML = `${pageHead('Online payments', 'Let customers pay by UPI, card or net banking on the website. Off until you turn it on.')}
    ${s.enabled
      ? `<p class="callout">${icon('check')} <span><b>Online payments are on${s.testMode ? ' in TEST mode' : ''}.</b> ${s.testMode ? 'Test keys take no real money: use them to try it, then switch to live keys.' : 'Customers see “Pay online” on unpaid orders. Paid orders are confirmed automatically.'}</span></p>`
      : `<p class="callout warn">${icon('alert')} <span><b>Online payments are off.</b> Customers pay from the WhatsApp invoice and you confirm with “Payment received”, as now.</span></p>`}
    <form id="gw-form" class="card settings-form">
      <h2 class="form-section">Gateway</h2>
      ${fieldHtml({ name: 'provider', label: 'Payment gateway', type: 'select', value: s.provider, options: s.providers.map((p) => ({ value: p.id, label: p.label })) })}
      ${fieldHtml({ name: 'enabled', label: 'Turn on online payments', type: 'checkbox', value: s.enabled })}
      ${fieldHtml({ name: 'orders', label: 'Offer for one-off orders', type: 'checkbox', value: s.orders })}
      ${fieldHtml({ name: 'subscriptions', label: 'Offer for meal plans', type: 'checkbox', value: s.subscriptions })}
      ${fieldHtml({ name: 'checkoutName', label: 'Name shown in the payment window', value: s.checkoutName, required: true })}
      <h2 class="form-section">Keys</h2>
      <p class="muted" style="margin:0">In the Razorpay Dashboard: Account &amp; Settings → API Keys. Start with Test Mode keys (rzp_test_…), then switch to Live keys once your account is activated.</p>
      ${s.keyIdFromEnv ? `<p class="muted">Key ID: <b>${esc(s.keyId)}</b> (set on the server)</p><input type="hidden" name="keyId" value="${esc(s.keyId)}">` : fieldHtml({ name: 'keyId', label: 'Key ID', value: s.keyId, placeholder: 'rzp_test_…' })}
      ${s.keySecretFromEnv ? `<p class="muted">Key secret: set on the server.</p>` : fieldHtml({ name: 'keySecret', label: 'Key secret', type: 'password', value: '', placeholder: s.keySecretSet ? '•••••••• (saved)' : '', help: secretHelp(s.keySecretSet, false) })}
      <h2 class="form-section">Webhook</h2>
      <p class="muted" style="margin:0">In Razorpay: Account &amp; Settings → Webhooks → Add new webhook. Paste this URL, choose a secret, and tick <b>payment.captured</b>, <b>order.paid</b> and <b>payment.failed</b>. The webhook confirms payments even when a customer closes the page too early.</p>
      <div class="invoice-actions"><code style="word-break:break-all">${esc(s.webhookUrl)}</code><button type="button" class="ghost small" id="gw-copy">Copy URL</button></div>
      ${s.webhookSecretFromEnv ? `<p class="muted">Webhook secret: set on the server.</p>` : fieldHtml({ name: 'webhookSecret', label: 'Webhook secret', type: 'password', value: '', placeholder: s.webhookSecretSet ? '•••••••• (saved)' : '', help: secretHelp(s.webhookSecretSet, false) })}
      ${!s.webhookSecretSet ? `<p class="callout warn">${icon('alert')} <span>No webhook secret yet: payments still confirm when the customer returns to the site, but add the webhook so none are missed.</span></p>` : ''}
      <p class="error" id="gw-error"></p>
      <div class="actions"><button type="submit">Save</button></div>
    </form>
    <div class="section-title"><h2>Recent online payments</h2></div>
    ${s.recent.length ? `<div class="table-wrap stack"><table><thead><tr><th>When</th><th>Customer</th><th>For</th><th>Status</th><th class="num">Amount</th></tr></thead><tbody>
      ${s.recent.map((r) => {
        const [label, cls] = STATUS[r.status] || [r.status, '']
        const what = r.orderId ? `Order #${r.orderId.slice(-6).toUpperCase()}` : `Meal plan #${String(r.subscriptionId).slice(-6).toUpperCase()}`
        return `<tr><td data-label="When">${esc(fmtTime(r.paidAt || r.createdAt))}</td><td data-label="Customer">${esc(r.customer)}</td>
          <td data-label="For">${esc(what)}${r.providerPaymentId ? `<br><span class="muted">${esc(r.providerPaymentId)}</span>` : ''}</td>
          <td data-label="Status"><span class="pill ${cls}">${esc(label)}</span>${r.method ? ` <span class="muted">${esc(r.method)}</span>` : ''}${r.error && r.status !== 'PAID' ? `<br><span class="muted">${esc(r.error)}</span>` : ''}</td>
          <td data-label="Amount" class="num"><b>${rupees(r.amount)}</b></td></tr>`
      }).join('')}</tbody></table></div>` : empty('No online payments yet.', 'card')}
    <p class="muted">Refunds: make them from the Razorpay Dashboard (Payments → the payment → Refund), then correct the amount on the order here.</p>`

  const form = $('#gw-form')
  const val = (n) => form.querySelector(`[name="${n}"]`)
  $('#gw-copy').onclick = async () => {
    try { await navigator.clipboard.writeText(s.webhookUrl); toast('Webhook URL copied') } catch { toast(s.webhookUrl) }
  }
  form.onsubmit = async (e) => {
    e.preventDefault()
    $('#gw-error').textContent = ''
    const body = {
      enabled: val('enabled').checked,
      provider: val('provider').value,
      keyId: val('keyId')?.value.trim() ?? '',
      keySecret: val('keySecret')?.value.trim() || undefined,
      webhookSecret: val('webhookSecret')?.value.trim() || undefined,
      checkoutName: val('checkoutName').value.trim(),
      orders: val('orders').checked,
      subscriptions: val('subscriptions').checked,
    }
    if (body.enabled && !s.enabled && !confirm(`Turn on online payments${/_live_/.test(body.keyId) ? ' with LIVE keys (real money)' : ''}? Customers will see “Pay online” on unpaid orders.`)) return
    try {
      await api('/admin/payment-gateway', { method: 'PUT', body })
      toast('Online payment settings saved')
      refresh()
    } catch (err) {
      $('#gw-error').textContent = err.message
    }
  }
}
