// Staff logins: the owner creates accounts that open only Orders, Kitchen and/or Delivery.
import { api, empty, esc, getMe, icon, openForm, pageHead, refresh, save, toast, view } from '../lib.js'

const AREAS = [
  { value: 'orders', label: 'Orders', note: 'see and update orders, notes and payments' },
  { value: 'kitchen', label: 'Kitchen', note: 'kitchen sheet and recipe cards' },
  { value: 'delivery', label: 'Delivery', note: 'delivery run: on the way, delivered, money collected' },
]
const areaLabel = (a) => AREAS.find((x) => x.value === a)?.label ?? a
const areaOptions = AREAS.map((a) => ({ value: a.value, label: `${a.label}: ${a.note}` }))

function staffCard(u) {
  return `<div class="item ${u.isActive ? '' : 'done'}">
    <div class="item-top"><div><h3>${esc(u.name)} ${u.isActive ? '' : '<span class="pill off">Switched off</span>'}</h3>
      <span class="item-sub">${esc(u.email)}${u.phone ? ` · ${esc(u.phone)}` : ''}</span></div></div>
    <div class="chips" style="margin:8px 0 0">${u.access.map((a) => `<span class="pill on">${esc(areaLabel(a))}</span>`).join(' ')}</div>
    <div class="item-actions">
      <button class="small ghost" data-edit="${u.id}">Edit sections</button>
      <button class="small ghost" data-pass="${u.id}">Reset password</button>
      <button class="small ghost" data-toggle="${u.id}">${u.isActive ? 'Switch off' : 'Switch on'}</button>
      <button class="small danger" data-del="${u.id}">Remove</button>
    </div></div>`
}

export async function staff() {
  const { owners, staff: list } = await api('/admin/staff')
  const me = getMe()
  view().innerHTML = `${pageHead('Staff logins', 'Give kitchen and delivery helpers their own login. They only see the sections you tick: no sales, payments page, customers or settings.', `<button id="add">${icon('plus')} Add staff login</button>`)}
    <div class="card"><h2>Who sees what</h2>
      <ul class="item-lines" style="margin:0">${AREAS.map((a) => `<li><span><b>${a.label}</b>: ${a.note}</span></li>`).join('')}</ul>
      <p class="muted" style="margin:10px 0 0">Staff sign in at this same admin page with the email and password you set. Customer names show, but staff can't open customer pages.</p></div>
    <div class="section-title"><h2>Staff</h2><span class="muted">${list.filter((u) => u.isActive).length} active</span></div>
    ${list.length ? `<div class="list">${list.map(staffCard).join('')}</div>` : empty('No staff logins yet. Add one for your cook or delivery person.', '🧑‍🍳')}
    <div class="section-title"><h2>Owners</h2><span class="muted">full access</span></div>
    <div class="list">${owners.map((u) => `<div class="item"><div class="item-top"><div><h3>${esc(u.name)}${u.id === me.id ? ' <span class="pill">You</span>' : ''}</h3>
      <span class="item-sub">${esc(u.email)}</span></div><span class="pill on">Everything</span></div></div>`).join('')}</div>`

  document.getElementById('add').onclick = async () => {
    const v = await openForm('Add staff login', [
      { name: 'name', label: 'Name', required: true },
      { name: 'email', label: 'Email (they sign in with this)', type: 'email', required: true },
      { name: 'phone', label: 'Phone (optional)', type: 'tel', inputmode: 'tel' },
      { name: 'password', label: 'Password (at least 8 characters)', type: 'text', required: true, help: 'Share it with them in person or on WhatsApp. You can reset it any time.' },
      { name: 'access', label: 'Sections they can open', type: 'checks', value: [], options: areaOptions },
    ], 'Create login')
    if (!v) return
    if (!v.access.length) return toast('Tick at least one section.')
    save(() => api('/admin/staff', { method: 'POST', body: { ...v, phone: v.phone || null } }), `Login created for ${v.name}`)
  }
  const find = (id) => list.find((u) => u.id === id)
  view().querySelectorAll('[data-edit]').forEach((b) => (b.onclick = async () => {
    const u = find(b.dataset.edit)
    const v = await openForm(`Edit ${u.name}`, [
      { name: 'name', label: 'Name', value: u.name, required: true },
      { name: 'phone', label: 'Phone (optional)', type: 'tel', value: u.phone || '', inputmode: 'tel' },
      { name: 'access', label: 'Sections they can open', type: 'checks', value: u.access, options: areaOptions },
    ])
    if (!v) return
    if (!v.access.length) return toast('Tick at least one section, or switch the login off.')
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
      toast(r?.switchedOff ? 'This login also has customer orders, so it was switched off instead.' : 'Login removed')
      refresh()
    } catch (err) { toast(err.message) }
  }))
}
