// Staff logins: only the super admin sees this page. They add owners (everything except this page)
// and staff (only Orders, Kitchen, Delivery and/or the community food production, packing and runner sheets), and can change, switch off or remove any login but their own.
import { api, empty, esc, getMe, icon, openForm, pageHead, refresh, save, toast, view } from '../lib.js'

const AREAS = [
  { value: 'orders', label: 'Orders', note: 'see and update orders, notes and payments' },
  { value: 'kitchen', label: 'Kitchen', note: 'kitchen sheet and recipe cards' },
  { value: 'delivery', label: 'Delivery', note: 'delivery run: on the way, delivered, money collected' },
  { value: 'cf_production', label: 'Community food production', note: 'production sheet and vessel recipe' },
  { value: 'cf_packing', label: 'Community food packing', note: 'packing sheet for every route, tick deliveries' },
  { value: 'cf_delivery', label: 'Community food delivery runner', note: 'only the drops you give them, tick delivered' },
]
const areaLabel = (a) => AREAS.find((x) => x.value === a)?.label ?? a
const areaOptions = AREAS.map((a) => ({ value: a.value, label: `${a.label}: ${a.note}` }))
const KINDS = [
  { value: 'STAFF', label: 'Staff: only the sections ticked below' },
  { value: 'OWNER', label: 'Owner: everything except Staff logins' },
]
const kindOf = (u) => (u.role === 'ADMIN' ? 'OWNER' : 'STAFF')

function actions(u) {
  return `<div class="item-actions">
      <button class="small ghost" data-edit="${u.id}">Edit access</button>
      <button class="small ghost" data-pass="${u.id}">Reset password</button>
      <button class="small ghost" data-toggle="${u.id}">${u.isActive ? 'Switch off' : 'Switch on'}</button>
      <button class="small danger" data-del="${u.id}">Remove</button>
    </div>`
}

function loginCard(u, me) {
  const off = u.isActive ? '' : ' <span class="pill off">Switched off</span>'
  const you = u.id === me.id ? ' <span class="pill">You</span>' : ''
  const badges = u.isSuperAdmin
    ? '<span class="pill orange">Super admin</span>'
    : u.role === 'ADMIN'
      ? '<span class="pill on">Everything except logins</span>'
      : u.access.map((a) => `<span class="pill on">${esc(areaLabel(a))}</span>`).join(' ')
  return `<div class="item ${u.isActive ? '' : 'done'}">
    <div class="item-top"><div><h3>${esc(u.name)}${you}${off}</h3>
      <span class="item-sub">${esc(u.email)}${u.phone ? ` · ${esc(u.phone)}` : ''}</span></div></div>
    <div class="chips" style="margin:8px 0 0">${badges}</div>
    ${u.isSuperAdmin ? '<p class="muted" style="margin:8px 0 0">Full access, and the only login that can add, change or remove logins.</p>' : actions(u)}
  </div>`
}

export async function staff() {
  const { owners, staff: list } = await api('/admin/staff')
  const me = getMe()
  view().innerHTML = `${pageHead('Staff logins', 'You are the super admin: only you can add logins and decide what each one opens.', `<button id="add">${icon('plus')} Add login</button>`)}
    <div class="card"><h2>Who sees what</h2>
      <ul class="item-lines" style="margin:0">
        <li><span><b>Super admin</b> (you): everything, plus this page</span></li>
        <li><span><b>Owner</b>: everything except this page</span></li>
        ${AREAS.map((a) => `<li><span><b>Staff with ${a.label}</b>: ${a.note}</span></li>`).join('')}
      </ul>
      <p class="muted" style="margin:10px 0 0">Everyone signs in at this same admin page with the email and password you set. Staff see customer names, but can't open customer pages, sales, payments or settings.</p></div>
    <div class="section-title"><h2>Owners</h2><span class="muted">full access</span></div>
    <div class="list">${owners.map((u) => loginCard(u, me)).join('')}</div>
    <div class="section-title"><h2>Staff</h2><span class="muted">${list.filter((u) => u.isActive).length} active</span></div>
    ${list.length ? `<div class="list">${list.map((u) => loginCard(u, me)).join('')}</div>` : empty('No staff logins yet. Add one for your cook or delivery person.', '🧑‍🍳')}`

  document.getElementById('add').onclick = async () => {
    const v = await openForm('Add login', [
      { name: 'name', label: 'Name', required: true },
      { name: 'email', label: 'Email (they sign in with this)', type: 'email', required: true },
      { name: 'phone', label: 'Phone (optional)', type: 'tel', inputmode: 'tel' },
      { name: 'password', label: 'Password (at least 8 characters)', type: 'text', required: true, help: 'Share it with them in person or on WhatsApp. You can reset it any time.' },
      { name: 'kind', label: 'Type of login', type: 'select', options: KINDS, value: 'STAFF' },
      { name: 'access', label: 'Sections a staff login can open', type: 'checks', value: [], options: areaOptions },
    ], 'Create login')
    if (!v) return
    if (v.kind === 'STAFF' && !v.access.length) return toast('Tick at least one section for a staff login.')
    save(() => api('/admin/staff', { method: 'POST', body: { ...v, phone: v.phone || null } }), `Login created for ${v.name}`)
  }
  const all = [...owners, ...list]
  const find = (id) => all.find((u) => u.id === id)
  view().querySelectorAll('[data-edit]').forEach((b) => (b.onclick = async () => {
    const u = find(b.dataset.edit)
    const v = await openForm(`Edit ${u.name}`, [
      { name: 'name', label: 'Name', value: u.name, required: true },
      { name: 'phone', label: 'Phone (optional)', type: 'tel', value: u.phone || '', inputmode: 'tel' },
      { name: 'kind', label: 'Type of login', type: 'select', options: KINDS, value: kindOf(u) },
      { name: 'access', label: 'Sections a staff login can open', type: 'checks', value: u.role === 'STAFF' ? u.access : [], options: areaOptions },
    ])
    if (!v) return
    if (v.kind === 'STAFF' && !v.access.length) return toast('Tick at least one section, or switch the login off.')
    save(() => api(`/admin/staff/${u.id}`, { method: 'PATCH', body: { ...v, phone: v.phone || null } }), 'Saved. Applies straight away.')
  }))
  view().querySelectorAll('[data-pass]').forEach((b) => (b.onclick = async () => {
    const u = find(b.dataset.pass)
    const v = await openForm(`New password for ${u.name}`, [
      { name: 'password', label: 'New password (at least 8 characters)', type: 'text', required: true, help: 'They are signed out on every phone and must sign in with the new password.' },
    ], 'Set password')
    if (v) save(() => api(`/admin/staff/${u.id}`, { method: 'PATCH', body: { password: v.password } }), 'Password changed')
  }))
  view().querySelectorAll('[data-toggle]').forEach((b) => (b.onclick = () => {
    const u = find(b.dataset.toggle)
    save(() => api(`/admin/staff/${u.id}`, { method: 'PATCH', body: { isActive: !u.isActive } }), u.isActive ? `${u.name} is signed out and can't sign in` : `${u.name} can sign in again`)
  }))
  view().querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
    const u = find(b.dataset.del)
    if (!confirm(`Remove ${u.name}'s login? Payments they recorded stay in your records.`)) return
    try {
      const r = await api(`/admin/staff/${u.id}`, { method: 'DELETE' })
      toast(r?.switchedOff ? 'This login has other records (like customer orders), so it was switched off instead.' : 'Login removed')
      refresh()
    } catch (err) { toast(err.message) }
  }))
}
