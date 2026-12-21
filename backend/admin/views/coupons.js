// Coupons and offers: discount codes, and referral credit settings.
import { api, empty, esc, fmtDate, icon, openForm, pageHead, plural, priceInput, rupees, save, stat, toPricePaise, view } from '../lib.js'

const couponText = (c) =>
  `${c.kind === 'PERCENT' ? `${c.value}% off` : `${rupees(c.value)} off`}${c.maxDiscount && c.kind === 'PERCENT' ? ` (up to ${rupees(c.maxDiscount)})` : ''}${c.minOrder ? ` on orders over ${rupees(c.minOrder)}` : ''}`

function couponFields(c = {}) {
  const editing = !!c.id
  return [
    ...(editing ? [] : [{ name: 'code', label: 'Code customers type', required: true, placeholder: 'e.g. WELCOME10', pattern: '[A-Za-z0-9_-]{3,30}', help: '3 to 30 letters or numbers. It can’t be changed later.' }]),
    { name: 'description', label: 'Shown to the customer', value: c.description, placeholder: 'e.g. 10% off your first bowl' },
    { name: 'kind', label: 'Type of discount', type: 'select', options: [{ value: 'PERCENT', label: 'Percentage off' }, { value: 'FLAT', label: 'Fixed amount off (₹)' }], value: c.kind || 'PERCENT' },
    { name: 'value', label: 'How much (percent, or ₹ for a fixed amount)', type: 'number', step: '1', min: 1, value: c.value == null ? '' : c.kind === 'FLAT' ? priceInput(c.value) : c.value, required: true, inputmode: 'decimal' },
    { name: 'maxDiscount', label: 'Biggest discount allowed (₹, optional)', type: 'number', step: '1', min: 0, value: c.maxDiscount ? priceInput(c.maxDiscount) : '', help: 'Useful for percentage coupons.' },
    { name: 'minOrder', label: 'Minimum order (₹)', type: 'number', step: '1', min: 0, value: c.minOrder ? priceInput(c.minOrder) : 0 },
    { name: 'startsOn', label: 'Starts on (optional)', type: 'date', value: c.startsOn || '' },
    { name: 'endsOn', label: 'Ends on (optional)', type: 'date', value: c.endsOn || '' },
    { name: 'usageLimit', label: 'Total uses allowed (empty = no limit)', type: 'number', value: c.usageLimit || '' },
    { name: 'perCustomerLimit', label: 'Uses per customer', type: 'number', min: 1, value: c.perCustomerLimit || 1, required: true },
    { name: 'firstOrderOnly', label: "Only for a customer's first order", type: 'checkbox', value: c.firstOrderOnly ?? false },
    { name: 'isActive', label: 'Switched on', type: 'checkbox', value: c.isActive ?? true },
  ]
}

function couponBody(v) {
  const n = (x) => (x === '' || x == null ? null : x)
  return {
    ...(v.code ? { code: v.code } : {}),
    description: v.description,
    kind: v.kind,
    value: v.kind === 'FLAT' ? toPricePaise(v.value) : Math.round(Number(v.value)),
    maxDiscount: n(v.maxDiscount) == null ? null : toPricePaise(v.maxDiscount),
    minOrder: toPricePaise(v.minOrder || 0),
    startsOn: n(v.startsOn),
    endsOn: n(v.endsOn),
    usageLimit: n(v.usageLimit) == null ? null : Number(v.usageLimit),
    perCustomerLimit: Number(v.perCustomerLimit || 1),
    firstOrderOnly: v.firstOrderOnly,
    isActive: v.isActive,
  }
}

export async function coupons() {
  const [list, ref] = await Promise.all([api('/admin/coupons'), api('/admin/referrals')])
  const s = ref.settings
  view().innerHTML = `${pageHead('Coupons & referrals', 'Discount codes for checkout, and credit for customers who invite friends.', `<button id="add">${icon('plus')} New coupon</button>`)}
    <div class="list">${list.map((c) => `<div class="item ${c.isActive ? '' : 'done'}"><div class="item-top"><div>
        <h3><span class="pill orange" style="font-size:14px;letter-spacing:.06em">${esc(c.code)}</span> ${c.isActive ? '' : '<span class="pill off">Off</span>'}</h3>
        <span class="item-sub">${esc(couponText(c))}${c.description ? ` · “${esc(c.description)}”` : ''}</span></div>
        <div style="text-align:right"><div class="amount">${plural(c.uses, 'use')}</div><span class="muted">${rupees(c.discountGiven)} given</span></div></div>
        <span class="item-sub">${[c.firstOrderOnly && 'First order only', `${plural(c.perCustomerLimit, 'use')} per customer`, c.usageLimit && `${c.usageLimit} uses in total`, c.startsOn && `from ${fmtDate(c.startsOn)}`, c.endsOn && `until ${fmtDate(c.endsOn)}`].filter(Boolean).join(' · ')}</span>
        <div class="item-actions"><button class="small ghost" data-edit="${c.id}">Edit</button>
          <button class="small ghost" data-toggle="${c.id}">${c.isActive ? 'Switch off' : 'Switch on'}</button>
          ${c.uses ? '' : `<button class="small danger" data-del="${c.id}">Delete</button>`}</div></div>`).join('') || empty('No coupons yet. Create one to run an offer.', 'tag')}</div>

    <div class="section-title"><h2>${icon('gift')} Referral credit</h2></div>
    <div class="card"><div class="card-head"><div><h2>${s.enabled ? 'Referrals are on' : 'Referrals are off'}</h2>
      <p class="muted" style="margin:4px 0 0">Each customer has an invite code in the app. A friend who signs up with it gets ${rupees(s.friendDiscount)} off their first order, and the customer earns ${rupees(s.rewardAmount)} credit once that order is paid. Credit is spent at checkout.</p></div>
      <button id="ref-edit" class="${s.enabled ? 'ghost' : 'primary'}">${s.enabled ? 'Change' : 'Turn on'}</button></div></div>
    <div class="stats">
      ${stat('Friends joined', ref.referrals.length)}
      ${stat('Credit earned', rupees(ref.totals.earned))}
      ${stat('Credit spent', rupees(ref.totals.spent))}
      ${stat('Credit unspent', rupees(ref.totals.outstanding), 'what customers can still use')}
    </div>
    ${ref.referrals.length ? `<div class="table-wrap stack"><table><thead><tr><th>Friend</th><th>Invited by</th><th>Joined</th><th>Reward</th></tr></thead><tbody>
      ${ref.referrals.map((r) => `<tr><td data-label="Friend"><a href="#/customer/${r.friend.id}">${esc(r.friend.name)}</a></td><td data-label="Invited by"><a href="#/customer/${r.referrer.id}">${esc(r.referrer.name)}</a></td>
        <td data-label="Joined">${fmtDate(r.joinedAt)}</td><td data-label="Reward">${r.rewardedAt ? `<span class="pill on">Paid ${fmtDate(r.rewardedAt)}</span>` : '<span class="pill">After first paid order</span>'}</td></tr>`).join('')}
      </tbody></table></div>` : ''}`

  document.getElementById('add').onclick = async () => {
    const v = await openForm('New coupon', couponFields(), 'Create coupon')
    if (v) save(() => api('/admin/coupons', { method: 'POST', body: couponBody(v) }), 'Coupon created')
  }
  view().querySelectorAll('[data-edit]').forEach((b) => (b.onclick = async () => {
    const c = list.find((x) => x.id === b.dataset.edit)
    const v = await openForm(`Edit ${c.code}`, couponFields(c))
    if (v) save(() => api(`/admin/coupons/${c.id}`, { method: 'PATCH', body: couponBody(v) }))
  }))
  view().querySelectorAll('[data-toggle]').forEach((b) => (b.onclick = () => {
    const c = list.find((x) => x.id === b.dataset.toggle)
    save(() => api(`/admin/coupons/${c.id}`, { method: 'PATCH', body: { isActive: !c.isActive } }), c.isActive ? 'Switched off' : 'Switched on')
  }))
  view().querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => {
    if (confirm('Delete this coupon?')) save(() => api(`/admin/coupons/${b.dataset.del}`, { method: 'DELETE' }), 'Deleted')
  }))
  document.getElementById('ref-edit').onclick = async () => {
    const v = await openForm('Referral credit', [
      { name: 'enabled', label: 'Referrals are on', type: 'checkbox', value: true },
      { name: 'friendDiscount', label: "Friend's discount on their first order (₹)", type: 'number', step: '1', min: 0, value: priceInput(s.friendDiscount), required: true },
      { name: 'rewardAmount', label: 'Credit for the customer who invited them (₹)', type: 'number', step: '1', min: 0, value: priceInput(s.rewardAmount), required: true },
    ])
    if (v) save(() => api('/admin/referrals/settings', { method: 'PUT', body: { enabled: v.enabled, friendDiscount: toPricePaise(v.friendDiscount), rewardAmount: toPricePaise(v.rewardAmount) } }), v.enabled ? 'Referrals are on' : 'Referrals are off')
  }
}
