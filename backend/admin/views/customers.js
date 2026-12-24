// Customers: searchable list, and one customer's pets, allergies, orders, plans, credit and notes.
import {
  addressText, api, contactButtons, dayName, download, empty, esc, fmtDate, fmtDay, icon, openForm, pageHead, plural, refresh, rupees, save, statusPill, toast, view, waLink,
} from '../lib.js'
import { bindOrderCards, orderCard } from './orders.js'

let q = ''

export async function customers() {
  const list = await api(`/admin/users${q ? '?search=' + encodeURIComponent(q) : ''}`)
  view().innerHTML = `${pageHead('Customers', 'Tap someone to see their pets, orders and notes.', `<button class="ghost" id="csv">${icon('download')} CSV</button><button id="add">${icon('plus')} Add</button>`)}
    <div class="toolbar"><input id="q" aria-label="Search customers" type="search" placeholder="Search name, email or phone" value="${esc(q)}"><button id="go" class="ghost">${icon('search')} Search</button></div>
    <div class="list">${list.map((u) => `<a class="item" href="#/customer/${u.id}"><div class="item-top"><div class="profile-head" style="gap:10px">
        <div class="avatar" style="width:40px;height:40px;font-size:18px">${esc(u.name.charAt(0).toUpperCase())}</div>
        <div><h3>${esc(u.name)}${u.role === 'ADMIN' ? ' <span class="pill orange">Admin</span>' : ''}${u.isLoyalty ? ' <span class="pill on">Loyal</span>' : ''}</h3>
        <span class="item-sub">${esc(u.phone || u.email)}</span></div></div>
        <div style="text-align:right"><div class="amount">${rupees(u.totalSpent)}</div><span class="muted">${plural(u.orderCount, 'order')}</span></div></div></a>`).join('') || empty('No customers match.', 'search')}</div>`
  const go = () => { q = document.getElementById('q').value.trim(); refresh() }
  document.getElementById('go').onclick = go
  document.getElementById('q').onkeydown = (e) => e.key === 'Enter' && go()
  document.getElementById('csv').onclick = () => download('/admin/export/customers.csv', 'customers.csv').catch((e) => toast(e.message))
  document.getElementById('add').onclick = async () => {
    const v = await openForm('Add an account', [
      { name: 'name', label: 'Name', required: true },
      { name: 'email', label: 'Email', type: 'email', required: true },
      { name: 'password', label: 'Temporary password (8+ characters)', required: true },
    ])
    // Owner and staff logins are added by the super admin on the Staff logins page.
    if (v) save(() => api('/admin/users', { method: 'POST', body: { ...v, role: 'CUSTOMER' } }), 'Account created')
  }
}

const ageText = (m) => (m < 12 ? plural(m, 'month') : plural(Math.floor(m / 12), 'year'))

export async function customer(id) {
  const u = await api(`/admin/users/${encodeURIComponent(id)}`)
  const first = u.name.split(' ')[0]
  view().innerHTML = `<a class="back" href="#/customers">${icon('left')} Customers</a>
    <div class="card"><div class="profile-head"><div class="avatar">${esc(u.name.charAt(0).toUpperCase())}</div>
      <div style="flex:1"><h1 style="font-size:22px">${esc(u.name)}</h1><span class="muted">Customer since ${fmtDate(u.createdAt)}${u.role === 'ADMIN' ? ' · Admin' : ''}${u.isActive ? '' : ' · Disabled'}</span></div></div>
      <div class="item-actions" style="margin-top:12px">${contactButtons(u.phone, `Hi ${first}, this is Nom Nom Tails. `)}<a class="btn small ghost" href="mailto:${esc(u.email)}">${icon('message')} Email</a><button class="small ghost" id="reset-link" title="A one-time link to set a new password, to send on WhatsApp">${icon('staff')} Password reset link</button></div>
      <dl class="kv" style="margin-top:12px"><dt>Phone</dt><dd>${esc(u.phone || 'Not given')}</dd><dt>Email</dt><dd>${esc(u.email)}</dd>
        ${u.addresses[0] ? `<dt>Address</dt><dd>${esc(addressText(u.addresses[0]))}${u.addresses.length > 1 ? ` <span class="muted">+${u.addresses.length - 1} more</span>` : ''}</dd>` : ''}
        <dt>Invite code</dt><dd>${esc(u.referralCode || '–')}${u.referredBy ? ` · invited by <a href="#/customer/${u.referredBy.id}">${esc(u.referredBy.name)}</a>` : ''}</dd></dl>
    </div>
    <div class="stats">
      <div class="stat hot"><span class="stat-label">Spent</span><b>${rupees(u.stats.spent)}</b><span class="stat-note">${plural(u.stats.orders, 'order')}</span></div>
      <div class="stat ${u.stats.due ? 'warn' : ''}"><span class="stat-label">Owes</span><b>${rupees(u.stats.due)}</b></div>
      <div class="stat"><span class="stat-label">Last order</span><b style="font-size:18px">${u.stats.lastOrder ? esc(fmtDay(u.stats.lastOrder)) : '–'}</b></div>
      <div class="stat"><span class="stat-label">Credit</span><b>${rupees(u.creditBalance)}</b><span class="stat-note">${plural(u.referrals.length, 'friend')} invited</span></div>
    </div>
    <div class="grid-2">
      <div class="card"><div class="card-head"><h2>${icon('heart')} Pets</h2></div>
        ${u.allergies.length ? `<div class="callout warn">${icon('alert')}<div><b>Allergies:</b> ${esc(u.allergies.join(', '))}</div></div>` : ''}
        ${u.pets.map((p) => `<div class="row-link"><div><b>${esc(p.name)}</b><div class="muted">${ageText(p.ageMonths)} · ${p.weightKg} kg · ${esc(p.activity.toLowerCase())} activity${p.isNeutered ? ' · neutered' : ''}</div></div>
          ${p.allergies.length ? `<span class="pill warn">No ${esc(p.allergies.join(', '))}</span>` : '<span class="pill on">No allergies</span>'}</div>`).join('') || '<p class="muted">No pets added yet.</p>'}
      </div>
      <div class="card"><div class="card-head"><h2>${icon('book')} Notes</h2><button class="small ghost" id="edit-note">Edit</button></div>
        <p style="white-space:pre-wrap;margin:0">${u.adminNote ? esc(u.adminNote) : '<span class="muted">Only you see these. Add delivery tips, preferences, anything useful.</span>'}</p>
      </div>
    </div>
    ${u.subscriptions.length ? `<div class="section-title"><h2>Meal plans</h2></div><div class="list">${u.subscriptions.map((s) => `<div class="item"><div class="item-top"><div><h3>${esc(s.mealPlanName)}</h3>
      <span class="item-sub">${esc(dayName(s.deliveryDay))} · ${fmtDate(s.startDate)} – ${fmtDate(s.endDate)}</span></div><div style="text-align:right">${statusPill(s.status)}<div class="muted" style="margin-top:4px">${rupees(s.settlement.paidAmount)} of ${rupees(s.price)} paid</div></div></div></div>`).join('')}</div>` : ''}
    <div class="section-title"><h2>Orders</h2><span class="muted">${plural(u.orders.length, 'order')}</span></div>
    <div class="list">${u.orders.map((o) => orderCard(o)).join('') || empty('No orders yet.', 'cart')}</div>
    ${u.creditHistory.length ? `<div class="section-title"><h2>Credit history</h2></div><div class="card">${u.creditHistory.map((c) => `<div class="row-link"><span>${esc(c.reason)}<br><span class="muted">${fmtDate(c.createdAt)}</span></span><b class="${c.amount > 0 ? 'up' : ''}">${c.amount > 0 ? '+' : '−'}${rupees(Math.abs(c.amount))}</b></div>`).join('')}</div>` : ''}`
  bindOrderCards(u.orders)
  document.getElementById('reset-link').onclick = async () => {
    if (!confirm(`Make a one-time password reset link for ${u.name}? Send it only to them: anyone with the link can set their password for the next 24 hours.`)) return
    try {
      const r = await api(`/admin/users/${encodeURIComponent(u.id)}/reset-link`, { method: 'POST' })
      const text = `Hi ${first}, here is your Nom Nom Tails link to set a new password (works once, for ${r.hours} hours): ${r.url}`
      const wa = waLink(r.phone, text)
      if (wa) window.open(wa, '_blank', 'noopener')
      else {
        await navigator.clipboard?.writeText(r.url).catch(() => {})
        prompt('No phone number saved. Copy this link and send it to the customer:', r.url)
      }
      toast('Reset link made. It works once, for 24 hours.')
    } catch (err) {
      toast(err.message)
    }
  }
  document.getElementById('edit-note').onclick = async () => {
    const v = await openForm(`Notes about ${u.name}`, [{ name: 'note', label: 'Only admins see this', type: 'textarea', value: u.adminNote }])
    if (v) save(() => api(`/admin/users/${u.id}`, { method: 'PATCH', body: { adminNote: v.note } }), 'Notes saved')
  }
}
