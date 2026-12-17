// Staff logins: only the super admin sees this page. They add owners (everything except this page)
// and staff, whose access is split in two: home pet food (Orders, Kitchen, Delivery) and community dog
// food (production, packing, runner). Every field of a login (name, email, phone, password, access) can be edited.
import { api, empty, esc, getMe, icon, openForm, pageHead, refresh, save, toast, view } from '../lib.js'

/** The two halves of the business. A staff login can have either, or both. */
const GROUPS = [
  {
    key: 'pet', label: 'Home pet food', short: 'Pet food', emoji: '🐶',
    areas: [
      { value: 'orders', label: 'Orders', note: 'see and update orders, notes and payments' },
      { value: 'kitchen', label: 'Kitchen', note: 'kitchen sheet and recipe cards' },
      { value: 'delivery', label: 'Delivery', note: 'delivery run: on the way, delivered' },
    ],
  },
  {
    key: 'cf', label: 'Community dog food', short: 'Community food', emoji: '🐾',
    areas: [
      { value: 'cf_production', label: 'Cooking', note: 'production sheet and vessel recipe' },
      { value: 'cf_packing', label: 'Packing', note: 'packing sheet for every route, tick deliveries' },
      { value: 'cf_delivery', label: 'Runner', note: 'only the drops you give them, tick delivered' },
    ],
  },
]
const groupOptions = (g) => g.areas.map((a) => ({ value: a.value, label: `${a.label}: ${a.note}` }))
/** Form fields: one tick list per half, so pet food and community food access are set separately. */
const accessFields = (current) => GROUPS.map((g) => ({
  name: `access_${g.key}`, label: `${g.emoji} ${g.label}`, type: 'checks', options: groupOptions(g),
  value: current.filter((a) => g.areas.some((x) => x.value === a)),
}))
const accessOf = (v) => GROUPS.flatMap((g) => v[`access_${g.key}`] ?? [])
const formBody = (v) => {
  const body = { ...v, access: accessOf(v), phone: v.phone || null }
  for (const g of GROUPS) delete body[`access_${g.key}`]
  return body
}
const KINDS = [
  { value: 'STAFF', label: 'Staff: only the sections ticked below' },
  { value: 'OWNER', label: 'Owner: everything except Staff logins' },
]
const kindOf = (u) => (u.role === 'ADMIN' ? 'OWNER' : 'STAFF')

function actions(u) {
  return `<div class="item-actions">
      <button class="small ghost" data-edit="${u.id}">Edit</button>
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
      : GROUPS.map((g) => {
        const has = g.areas.filter((a) => u.access.includes(a.value))
        return has.length ? `<span class="pill on">${g.emoji} ${esc(g.short)}: ${has.map((a) => esc(a.label)).join(', ')}</span>` : ''
      }).join(' ')
  return `<div class="item ${u.isActive ? '' : 'done'}">
    <div class="item-top"><div><h3>${esc(u.name)}${you}${off}</h3>
      <span class="item-sub">${esc(u.email)}${u.phone ? ` · ${esc(u.phone)}` : ''}</span></div></div>
    <div class="chips" style="margin:8px 0 0">${badges}</div>
    ${u.isSuperAdmin ? `<p class="muted" style="margin:8px 0 0">Full access, and the only login that can add, change or remove logins.</p>
      <div class="item-actions"><button class="small ghost" data-edit="${u.id}">Edit</button></div>` : actions(u)}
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
      </ul>
      ${GROUPS.map((g) => `<p style="margin:12px 0 4px"><b>${g.emoji} ${g.label} staff</b></p>
      <ul class="item-lines" style="margin:0">${g.areas.map((a) => `<li><span><b>${a.label}</b>: ${a.note}</span></li>`).join('')}</ul>`).join('')}
      <p class="muted" style="margin:10px 0 0">Pet food staff never see community food, and community food staff never see pet food orders, unless you tick both.</p>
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
      { type: 'section', label: 'What a staff login can open' },
      ...accessFields([]),
    ], 'Create login')
    if (!v) return
    const body = formBody(v)
    if (v.kind === 'STAFF' && !body.access.length) return toast('Tick at least one section for a staff login.')
    save(() => api('/admin/staff', { method: 'POST', body }), `Login created for ${v.name}`)
  }
  const all = [...owners, ...list]
  const find = (id) => all.find((u) => u.id === id)
  view().querySelectorAll('[data-edit]').forEach((b) => (b.onclick = async () => {
    const u = find(b.dataset.edit)
    const v = await openForm(`Edit ${u.name}`, [
      { name: 'name', label: 'Name', value: u.name, required: true },
      { name: 'email', label: 'Email (they sign in with this)', type: 'email', value: u.email, required: true },
      { name: 'phone', label: 'Phone (optional)', type: 'tel', value: u.phone || '', inputmode: 'tel' },
      { name: 'password', label: 'New password (leave empty to keep the current one)', type: 'text', help: 'A new password signs them out on every phone.' },
      ...(u.isSuperAdmin ? [] : [
        { name: 'kind', label: 'Type of login', type: 'select', options: KINDS, value: kindOf(u) },
        { type: 'section', label: 'What a staff login can open' },
        ...accessFields(u.role === 'STAFF' ? u.access : []),
      ]),
    ])
    if (!v) return
    const body = formBody(v)
    if (!body.password) delete body.password
    else if (body.password.length < 8) return toast('The new password needs at least 8 characters.')
    if (u.isSuperAdmin) { delete body.access; delete body.kind }
    else if (v.kind === 'STAFF' && !body.access.length) return toast('Tick at least one section, or switch the login off.')
    save(() => api(`/admin/staff/${u.id}`, { method: 'PATCH', body }), 'Saved. Applies straight away.')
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
