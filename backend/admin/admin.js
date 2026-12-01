// Nom Nom Tails admin page. Plain JavaScript, talks to this same API under /api/admin.
const $ = (sel, el = document) => el.querySelector(sel)
const view = $('#view')
const TOKEN_KEY = 'nnt_admin_token'
let token = ''
try { token = localStorage.getItem(TOKEN_KEY) || '' } catch {}

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const rupees = (paise) => `₹${(Number(paise || 0) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const toPaise = (r) => Math.round(parseFloat(r || '0') * 100)
const fmtDate = (d) => (d ? new Date(d.length === 10 ? d + 'T00:00:00' : d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '')
const pill = (on, yes = 'Live', no = 'Hidden') => `<span class="pill ${on ? 'on' : 'off'}">${on ? yes : no}</span>`

function toast(msg) {
  const t = $('#toast')
  t.textContent = msg
  t.classList.add('show')
  clearTimeout(toast.timer)
  toast.timer = setTimeout(() => t.classList.remove('show'), 2500)
}

async function api(path, { method = 'GET', body, form } = {}) {
  const headers = { Authorization: `Bearer ${token}` }
  if (body) headers['Content-Type'] = 'application/json'
  const res = await fetch(`/api${path}`, { method, headers, body: form ?? (body ? JSON.stringify(body) : undefined) })
  if (res.status === 204) return null
  const json = await res.json().catch(() => ({}))
  if (res.status === 401) { signOut(); throw new Error('Please sign in again.') }
  if (!res.ok) throw new Error(json.error?.message || `Error ${res.status}`)
  return json.data
}

// ---- Sign in ----

function signOut() {
  token = ''
  try { localStorage.removeItem(TOKEN_KEY) } catch {}
  $('#app').hidden = true
  $('#login').hidden = false
}

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault()
  const f = new FormData(e.target)
  $('#login-error').textContent = ''
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: f.get('email'), password: f.get('password') }),
    })
    const json = await res.json()
    if (!res.ok) throw new Error(json.error?.message || 'Sign in failed')
    if (json.data.user.role !== 'ADMIN') throw new Error('This account is not an admin.')
    token = json.data.token
    try { localStorage.setItem(TOKEN_KEY, token) } catch {}
    start()
  } catch (err) {
    $('#login-error').textContent = err.message
  }
})
$('#logout').addEventListener('click', signOut)

// ---- Dialog form helper ----

/** fields: [{ name, label, type, value, options, help }] ; resolves with values or null */
function openForm(title, fields, submitLabel = 'Save') {
  const dialog = $('#dialog')
  const form = $('#dialog-form')
  form.innerHTML = `<h3>${esc(title)}</h3>` + fields.map(fieldHtml).join('') +
    `<p class="error" id="dialog-error"></p><div class="row"><button value="ok">${esc(submitLabel)}</button><button value="cancel" class="ghost" formnovalidate>Cancel</button></div>`
  form.querySelectorAll('input[type=file]').forEach((input) => {
    input.addEventListener('change', async () => {
      const target = form.querySelector(`[name="${input.dataset.target}"]`)
      const fd = new FormData()
      fd.append('file', input.files[0])
      try {
        const up = await api('/admin/uploads', { method: 'POST', form: fd })
        target.value = up.url
        toast('Image uploaded')
      } catch (err) { $('#dialog-error').textContent = err.message }
    })
  })
  dialog.showModal()
  return new Promise((resolve) => {
    dialog.addEventListener('close', function onClose() {
      dialog.removeEventListener('close', onClose)
      if (dialog.returnValue !== 'ok') return resolve(null)
      const values = {}
      for (const f of fields) {
        if (f.type === 'checks') values[f.name] = [...form.querySelectorAll(`[name="${f.name}"]:checked`)].map((c) => c.value)
        else if (f.type === 'checkbox') values[f.name] = form.querySelector(`[name="${f.name}"]`).checked
        else if (f.type !== 'file') values[f.name] = form.querySelector(`[name="${f.name}"]`).value
      }
      resolve(values)
    })
  })
}

function fieldHtml(f) {
  const v = esc(f.value ?? '')
  const help = f.help ? `<span class="muted">${esc(f.help)}</span>` : ''
  if (f.type === 'textarea') return `<label>${esc(f.label)}<textarea name="${f.name}">${v}</textarea>${help}</label>`
  if (f.type === 'select') return `<label>${esc(f.label)}<select name="${f.name}">${f.options.map((o) => `<option ${o === f.value ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`
  if (f.type === 'checkbox') return `<label class="checks" style="border:0;padding:0"><label><input type="checkbox" name="${f.name}" ${f.value ? 'checked' : ''}/> ${esc(f.label)}</label></label>`
  if (f.type === 'checks') return `<label>${esc(f.label)}<div class="checks">${f.options.map((o) => `<label><input type="checkbox" name="${f.name}" value="${esc(o.value)}" ${f.value?.includes(o.value) ? 'checked' : ''}/> ${esc(o.label)}</label>`).join('') || '<span class="muted">Nothing to choose yet</span>'}</div></label>`
  if (f.type === 'image') return `<label>${esc(f.label)}<input name="${f.name}" value="${v}" placeholder="https://… or upload below" /></label><label>Upload image<input type="file" accept="image/*" data-target="${f.name}" /></label>`
  const extra = [f.pattern && `pattern="${esc(f.pattern)}"`, f.inputmode && `inputmode="${esc(f.inputmode)}"`, f.list && `list="${f.name}-options"`].filter(Boolean).join(' ')
  const datalist = f.list ? `<datalist id="${f.name}-options">${f.list.map((o) => `<option value="${esc(o)}">`).join('')}</datalist>` : ''
  return `<label>${esc(f.label)}<input name="${f.name}" type="${f.type || 'text'}" value="${v}" ${f.required ? 'required' : ''} ${f.step ? `step="${f.step}"` : ''} ${extra}/>${datalist}${help}</label>`
}

async function save(fn, msg = 'Saved') {
  try { await fn(); toast(msg); render() } catch (err) { toast(err.message) }
}

// ---- Tabs ----

let tab = 'dashboard'
try { tab = localStorage.getItem('nnt_admin_tab') || 'dashboard' } catch {}
$('#tabs').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-tab]')
  if (!b) return
  tab = b.dataset.tab
  try { localStorage.setItem('nnt_admin_tab', tab) } catch {}
  render()
})

const views = {
  async dashboard() {
    const s = await api('/admin/stats')
    view.innerHTML = `<div class="stats">
      ${[['Deliveries today', s.deliveriesToday], ['Pending orders', s.pendingOrders], ['All orders', s.orders], ['Revenue (not cancelled, excl. kindness)', rupees(s.revenue)], ['Active subscriptions', s.activeSubscriptions], ['Customers', s.customers]]
        .map(([l, v]) => `<div class="card stat"><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('')}
    </div>`
  },

  async orders() {
    const statuses = ['PENDING', 'CONFIRMED', 'READY_FOR_DELIVERY', 'IN_DELIVERY', 'DELIVERED', 'CANCELLED']
    const f = views.orders.filter ??= { status: '', from: '', to: '', search: '' }
    const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString()
    const list = await api(`/admin/orders${qs ? '?' + qs : ''}`)
    view.innerHTML = `<div class="row"><h2>Orders</h2>
      <select id="f-status"><option value="">All statuses</option>${statuses.map((s) => `<option ${s === f.status ? 'selected' : ''}>${s}</option>`).join('')}</select>
      <label>From <input type="date" id="f-from" value="${f.from}"></label><label>To <input type="date" id="f-to" value="${f.to}"></label>
      <input id="f-search" placeholder="Search name, email, phone" value="${esc(f.search)}" style="max-width:220px"><button id="f-go" class="ghost">Filter</button></div>
      <div class="table-wrap"><table><thead><tr><th>Delivery</th><th>Customer</th><th>Items</th><th>Total</th><th>Payment</th><th>Address</th><th>Status</th></tr></thead><tbody>
      ${list.map((o) => `<tr>
        <td><b>${fmtDate(o.deliveryDate)}</b><div class="muted">${esc(o.slot || '')}</div><div class="muted">#${esc(o.id.slice(-8))}</div></td>
        <td>${esc(o.customer.name)}<div class="muted">${esc(o.customer.phone || '')}<br>${esc(o.customer.email)}</div></td>
        <td>${o.items.map((i) => `${i.quantity} × ${esc((i.dish || i.product).name)}`).join('<br>')}</td>
        <td>${rupees(o.settlement.totalAmount)}${(o.contributions || []).map((c) => `<div class="muted">incl. ${rupees(c.amount)} for ${esc(c.campaign)}</div>`).join('')}</td>
        <td><span class="pill ${o.settlement.status === 'SETTLED' ? 'on' : ''}">${esc(o.settlement.status || 'UNSETTLED')}</span>
          <div class="muted">${rupees(o.settlement.paidAmount)} paid${o.settlement.method ? ' · ' + esc(o.settlement.method) : ''}</div>
          <button class="small ghost" data-pay="${o.id}">Record payment</button></td>
        <td class="muted">${esc([o.address.fullName, o.address.phone, o.address.line1, o.address.line2, o.address.city, o.address.pin].filter(Boolean).join(', '))}</td>
        <td><select data-order="${o.id}">${statuses.map((s) => `<option ${s === o.status ? 'selected' : ''}>${s}</option>`).join('')}</select></td>
      </tr>`).join('') || '<tr><td colspan="7" class="muted">No orders match.</td></tr>'}
      </tbody></table></div>`
    $('#f-go').onclick = () => {
      Object.assign(f, { status: $('#f-status').value, from: $('#f-from').value, to: $('#f-to').value, search: $('#f-search').value })
      render()
    }
    view.querySelectorAll('[data-pay]').forEach((b) => (b.onclick = async () => {
      const o = list.find((x) => x.id === b.dataset.pay)
      const v = await openForm('Record payment', [
        { name: 'paid', label: `Amount received (₹) of ${rupees(o.settlement.totalAmount)}`, type: 'number', step: '0.01', value: (o.settlement.paidAmount || o.settlement.totalAmount) / 100, required: true },
        { name: 'method', label: 'Method', type: 'select', options: ['CASH', 'UPI', 'ONLINE'], value: o.settlement.method || 'CASH' },
      ])
      if (v) save(() => api(`/admin/orders/${o.id}`, { method: 'PATCH', body: { paidAmount: toPaise(v.paid), paymentMethod: v.method } }), 'Payment recorded')
    }))
    view.querySelectorAll('select[data-order]').forEach((sel) =>
      sel.addEventListener('change', () => save(() => api(`/admin/orders/${sel.dataset.order}`, { method: 'PATCH', body: { status: sel.value } }), 'Status updated, customer notified')),
    )
  },

  async products() {
    const list = await api('/admin/products')
    const fields = (p = {}) => [
      { name: 'name', label: 'Name', value: p.name, required: true },
      { name: 'description', label: 'Description', type: 'textarea', value: p.description },
      { name: 'price', label: 'Price (₹)', type: 'number', step: '0.01', value: p.price != null ? p.price / 100 : '', required: true },
      { name: 'imageUrl', label: 'Image link', type: 'image', value: p.imageUrl },
      { name: 'sortOrder', label: 'Display order (lower shows first)', type: 'number', value: p.sortOrder ?? 0 },
      { name: 'isActive', label: 'Show on the website', type: 'checkbox', value: p.isActive ?? true },
    ]
    const toBody = (v) => ({ ...v, price: toPaise(v.price), sortOrder: Number(v.sortOrder || 0), imageUrl: v.imageUrl || null })
    view.innerHTML = `<div class="row"><h2>Products</h2><button id="add">Add product</button></div>
      <div class="table-wrap"><table><thead><tr><th></th><th>Name</th><th>Price</th><th>Status</th><th></th></tr></thead><tbody>
      ${list.map((p) => `<tr><td>${p.imageUrl ? `<img src="${esc(p.imageUrl)}" alt="">` : ''}</td><td>${esc(p.name)}<div class="muted">${esc(p.description.slice(0, 120))}</div></td>
        <td>${rupees(p.price)}</td><td>${pill(p.isActive)}</td>
        <td><button class="small ghost" data-edit="${p.id}">Edit</button> <button class="small danger" data-del="${p.id}">Remove</button></td></tr>`).join('')}
      </tbody></table></div>`
    $('#add').onclick = async () => { const v = await openForm('Add product', fields()); if (v) save(() => api('/admin/products', { method: 'POST', body: toBody(v) })) }
    view.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = async () => {
      const p = list.find((x) => x.id === b.dataset.edit)
      const v = await openForm('Edit product', fields(p))
      if (v) save(() => api(`/admin/products/${p.id}`, { method: 'PATCH', body: toBody(v) }))
    }))
    view.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => {
      if (confirm('Remove this product? If it was ever ordered it is hidden instead, so order history stays.')) save(() => api(`/admin/products/${b.dataset.del}`, { method: 'DELETE' }), 'Removed')
    }))
  },

  async plans() {
    const [list, products] = await Promise.all([api('/admin/meal-plans'), api('/admin/products')])
    const fields = (m = {}) => [
      { name: 'name', label: 'Name', value: m.name, required: true },
      { name: 'description', label: 'Description', type: 'textarea', value: m.description },
      { name: 'price', label: 'Price per month (₹)', type: 'number', step: '0.01', value: m.price != null ? m.price / 100 : '', required: true },
      { name: 'imageUrl', label: 'Image link', type: 'image', value: m.imageUrl },
      { name: 'dishIds', label: 'Products in this plan', type: 'checks', value: (m.dishes || []).map((d) => d.dishId), options: products.map((p) => ({ value: p.id, label: p.name })) },
      { name: 'sortOrder', label: 'Display order', type: 'number', value: m.sortOrder ?? 0 },
      { name: 'isActive', label: 'Show on the website', type: 'checkbox', value: m.isActive ?? true },
    ]
    const toBody = (v) => ({ ...v, price: toPaise(v.price), sortOrder: Number(v.sortOrder || 0), imageUrl: v.imageUrl || null })
    view.innerHTML = `<div class="row"><h2>Meal plans</h2><button id="add">Add meal plan</button></div>
      <div class="table-wrap"><table><thead><tr><th></th><th>Name</th><th>Includes</th><th>Price</th><th>Status</th><th></th></tr></thead><tbody>
      ${list.map((m) => `<tr><td>${m.imageUrl ? `<img src="${esc(m.imageUrl)}" alt="">` : ''}</td><td>${esc(m.name)}</td>
        <td class="muted">${m.dishes.map((d) => esc(d.name)).join('<br>')}</td><td>${rupees(m.price)}</td><td>${pill(m.isActive)}</td>
        <td><button class="small ghost" data-edit="${m.id}">Edit</button> <button class="small danger" data-del="${m.id}">Remove</button></td></tr>`).join('')}
      </tbody></table></div>`
    $('#add').onclick = async () => { const v = await openForm('Add meal plan', fields()); if (v) save(() => api('/admin/meal-plans', { method: 'POST', body: toBody(v) })) }
    view.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = async () => {
      const m = list.find((x) => x.id === b.dataset.edit)
      const v = await openForm('Edit meal plan', fields(m))
      if (v) save(() => api(`/admin/meal-plans/${m.id}`, { method: 'PATCH', body: toBody(v) }))
    }))
    view.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => {
      if (confirm('Remove this meal plan? If anyone subscribed it is hidden instead.')) save(() => api(`/admin/meal-plans/${b.dataset.del}`, { method: 'DELETE' }), 'Removed')
    }))
  },

  async slots() {
    const days = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY']
    const list = await api('/admin/timeslots')
    const fields = (s = {}) => [
      { name: 'day', label: 'Day', type: 'select', options: days, value: s.day || 'MONDAY' },
      { name: 'startTime', label: 'Start (24-hour)', type: 'time', value: s.startTime || '07:00', required: true },
      { name: 'endTime', label: 'End (24-hour)', type: 'time', value: s.endTime || '09:00', required: true },
      { name: 'isActive', label: 'Customers can pick this slot', type: 'checkbox', value: s.isActive ?? true },
    ]
    view.innerHTML = `<div class="row"><h2>Delivery slots</h2><button id="add">Add slot</button></div>
      <div class="table-wrap"><table><thead><tr><th>Day</th><th>Time</th><th>Status</th><th></th></tr></thead><tbody>
      ${list.map((s) => `<tr><td>${s.day}</td><td>${s.startTime} – ${s.endTime}</td><td>${pill(s.isActive, 'Open', 'Closed')}</td>
        <td><button class="small ghost" data-edit="${s.id}">Edit</button> <button class="small danger" data-del="${s.id}">Delete</button></td></tr>`).join('') || '<tr><td colspan="4" class="muted">No slots yet. Customers cannot check out until you add some.</td></tr>'}
      </tbody></table></div>`
    $('#add').onclick = async () => { const v = await openForm('Add delivery slot', fields()); if (v) save(() => api('/admin/timeslots', { method: 'POST', body: v })) }
    view.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = async () => {
      const s = list.find((x) => x.id === b.dataset.edit)
      const v = await openForm('Edit delivery slot', fields(s))
      if (v) save(() => api(`/admin/timeslots/${s.id}`, { method: 'PATCH', body: v }))
    }))
    view.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => {
      if (confirm('Delete this slot? Past orders keep their time.')) save(() => api(`/admin/timeslots/${b.dataset.del}`, { method: 'DELETE' }), 'Deleted')
    }))
  },

  async pincodes() {
    const f = views.pincodes.filter ??= { q: '', zone: '', status: '' }
    const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString()
    const [list, all] = await Promise.all([api(`/admin/pincodes${qs ? '?' + qs : ''}`), qs ? api('/admin/pincodes') : null])
    const zones = [...new Set((all ?? list).map((p) => p.zone))].sort()
    const fields = (p = {}) => [
      { name: 'pincode', label: 'Pincode (6 digits)', value: p.pincode, required: true, pattern: '[1-9][0-9]{5}', inputmode: 'numeric' },
      { name: 'areaName', label: 'Area name (shown to customers)', value: p.areaName, required: true, help: 'e.g. Sahakar Nagar & Amruthahalli' },
      { name: 'localities', label: 'Localities covered', type: 'textarea', value: (p.localities || []).join(', '), help: 'Separate with commas' },
      { name: 'zone', label: 'Zone', value: p.zone, required: true, list: zones, help: 'Pick an existing zone or type a new one' },
      { name: 'latitude', label: 'Latitude (map centre)', type: 'number', step: 'any', value: p.latitude ?? '', help: 'Right-click the spot in Google Maps to copy its coordinates' },
      { name: 'longitude', label: 'Longitude (map centre)', type: 'number', step: 'any', value: p.longitude ?? '' },
      { name: 'isActive', label: 'We deliver here now', type: 'checkbox', value: p.isActive ?? true },
    ]
    const num = (v) => (v === '' || v == null ? null : Number(v))
    const toBody = (v) => ({ ...v, latitude: num(v.latitude), longitude: num(v.longitude) })
    const activeCount = (all ?? list).filter((p) => p.isActive).length
    view.innerHTML = `<div class="row"><h2>Delivery areas / Pincodes</h2><span class="muted">${activeCount} active of ${(all ?? list).length}</span><button id="add">Add pincode</button></div>
      <p class="muted" style="margin-top:-6px">Orders are only accepted for these pincodes when active. Changes show on the website's checker and coverage map straight away.</p>
      <div class="row">
        <input id="f-q" placeholder="Search pincode, area or locality" value="${esc(f.q)}" style="max-width:260px">
        <select id="f-zone" style="max-width:240px"><option value="">All zones</option>${zones.map((z) => `<option ${z === f.zone ? 'selected' : ''}>${esc(z)}</option>`).join('')}</select>
        <select id="f-status" style="max-width:160px">${[['', 'Any status'], ['active', 'Active'], ['inactive', 'Paused']].map(([v, l]) => `<option value="${v}" ${v === f.status ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <button id="f-go" class="ghost">Filter</button>
      </div>
      <div class="table-wrap"><table><thead><tr><th>Pincode</th><th>Area</th><th>Zone</th><th>Status</th><th></th></tr></thead><tbody>
      ${list.map((p) => `<tr><td><b>${esc(p.pincode)}</b>${p.latitude == null ? '<div class="muted">No map point</div>' : ''}</td>
        <td>${esc(p.areaName)}<div class="muted">${esc(p.localities.join(', '))}</div></td>
        <td class="muted">${esc(p.zone)}</td>
        <td>${pill(p.isActive, 'Active', 'Paused')}</td>
        <td style="white-space:nowrap"><button class="small ghost" data-toggle="${p.id}">${p.isActive ? 'Pause' : 'Resume'}</button>
          <button class="small ghost" data-edit="${p.id}">Edit</button> <button class="small danger" data-del="${p.id}">Delete</button></td></tr>`).join('') || '<tr><td colspan="5" class="muted">No pincodes match.</td></tr>'}
      </tbody></table></div>`
    const apply = () => { Object.assign(f, { q: $('#f-q').value.trim(), zone: $('#f-zone').value, status: $('#f-status').value }); render() }
    $('#f-go').onclick = apply
    $('#f-zone').onchange = apply
    $('#f-status').onchange = apply
    $('#f-q').onkeydown = (e) => { if (e.key === 'Enter') apply() }
    $('#add').onclick = async () => { const v = await openForm('Add pincode', fields()); if (v) save(() => api('/admin/pincodes', { method: 'POST', body: toBody(v) }), 'Pincode added') }
    view.querySelectorAll('[data-toggle]').forEach((b) => (b.onclick = () => {
      const p = list.find((x) => x.id === b.dataset.toggle)
      save(() => api(`/admin/pincodes/${p.id}`, { method: 'PATCH', body: { isActive: !p.isActive } }), p.isActive ? `Paused ${p.pincode}` : `Resumed ${p.pincode}`)
    }))
    view.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = async () => {
      const p = list.find((x) => x.id === b.dataset.edit)
      const v = await openForm(`Edit ${p.pincode}`, fields(p))
      if (v) save(() => api(`/admin/pincodes/${p.id}`, { method: 'PATCH', body: toBody(v) }))
    }))
    view.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => {
      const p = list.find((x) => x.id === b.dataset.del)
      if (confirm(`Delete ${p.pincode} (${p.areaName})? Customers there won't be able to order. To stop deliveries for a while, use Pause instead.`)) {
        save(() => api(`/admin/pincodes/${p.id}`, { method: 'DELETE' }), 'Deleted')
      }
    }))
  },

  async subs() {
    const statuses = ['PENDING', 'ACTIVE', 'PAUSED', 'CANCELLED', 'EXPIRED']
    const list = await api('/admin/subscriptions')
    view.innerHTML = `<div class="row"><h2>Subscriptions</h2></div>
      <div class="table-wrap"><table><thead><tr><th>Customer</th><th>Plan</th><th>Dates</th><th>Slot</th><th>Price</th><th>Status</th></tr></thead><tbody>
      ${list.map((s) => `<tr><td>${esc(s.customer?.name)}<div class="muted">${esc(s.customer?.phone || '')} ${esc(s.customer?.email)}</div></td>
        <td>${esc(s.mealPlanName)}</td><td>${fmtDate(s.startDate)} – ${fmtDate(s.endDate)}${s.isAutoRenew ? '<div class="muted">Auto-renew</div>' : ''}</td>
        <td class="muted">${esc(s.slot || '')}</td><td>${rupees(s.price)}</td>
        <td><select data-sub="${s.id}">${statuses.map((x) => `<option ${x === s.status ? 'selected' : ''}>${x}</option>`).join('')}</select></td></tr>`).join('') || '<tr><td colspan="6" class="muted">No subscriptions yet.</td></tr>'}
      </tbody></table></div>`
    view.querySelectorAll('select[data-sub]').forEach((sel) =>
      sel.addEventListener('change', () => save(() => api(`/admin/subscriptions/${sel.dataset.sub}`, { method: 'PATCH', body: { status: sel.value } }), 'Subscription updated')),
    )
  },

  async campaigns() {
    const list = await api('/admin/campaigns')
    const fields = (c = {}) => [
      { name: 'name', label: 'Name', value: c.name, required: true },
      { name: 'description', label: 'Description', type: 'textarea', value: c.description },
      { name: 'costAmount', label: 'Contribution per order (₹)', type: 'number', step: '0.01', value: c.costAmount != null ? c.costAmount / 100 : '', required: true },
      { name: 'imageUrl', label: 'Image link', type: 'image', value: c.imageUrl },
      { name: 'isActive', label: 'Show at checkout', type: 'checkbox', value: c.isActive ?? true },
    ]
    const toBody = (v) => ({ ...v, costAmount: toPaise(v.costAmount), imageUrl: v.imageUrl || null })
    view.innerHTML = `<div class="row"><h2>Kindness campaigns</h2><button id="add">Add campaign</button></div>
      <div class="table-wrap"><table><thead><tr><th>Name</th><th>Per contribution</th><th>Raised</th><th>Status</th><th></th></tr></thead><tbody>
      ${list.map((c) => `<tr><td>${esc(c.name)}<div class="muted">${esc(c.description)}</div></td><td>${rupees(c.costAmount)}</td>
        <td>${rupees(c.summary.totalRaised)}<div class="muted">${c.summary.successfulContributionCount} contributions</div></td><td>${pill(c.isActive)}</td>
        <td><button class="small ghost" data-edit="${c.id}">Edit</button></td></tr>`).join('')}
      </tbody></table></div>`
    $('#add').onclick = async () => { const v = await openForm('Add campaign', fields()); if (v) save(() => api('/admin/campaigns', { method: 'POST', body: toBody(v) })) }
    view.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = async () => {
      const c = list.find((x) => x.id === b.dataset.edit)
      const v = await openForm('Edit campaign', fields(c))
      if (v) save(() => api(`/admin/campaigns/${c.id}`, { method: 'PATCH', body: toBody(v) }))
    }))
  },

  async users() {
    const q = (views.users.q ??= '')
    const list = await api(`/admin/users${q ? '?search=' + encodeURIComponent(q) : ''}`)
    view.innerHTML = `<div class="row"><h2>Customers</h2><input id="q" placeholder="Search" value="${esc(q)}" style="max-width:220px"><button id="go" class="ghost">Search</button><button id="add">Add staff or customer</button></div>
      <div class="table-wrap"><table><thead><tr><th>Name</th><th>Contact</th><th>Orders</th><th>Spent</th><th>Joined</th><th>Role</th></tr></thead><tbody>
      ${list.map((u) => `<tr><td>${esc(u.name)}${u.isLoyalty ? ' <span class="pill on">Loyal</span>' : ''}</td><td class="muted">${esc(u.email)}<br>${esc(u.phone || '')}</td>
        <td>${u.orderCount}</td><td>${rupees(u.totalSpent)}</td><td>${fmtDate(u.createdAt)}</td>
        <td><select data-user="${u.id}"><option ${u.role === 'CUSTOMER' ? 'selected' : ''}>CUSTOMER</option><option ${u.role === 'ADMIN' ? 'selected' : ''}>ADMIN</option></select></td></tr>`).join('')}
      </tbody></table></div>`
    $('#go').onclick = () => { views.users.q = $('#q').value; render() }
    $('#add').onclick = async () => {
      const v = await openForm('Add account', [
        { name: 'name', label: 'Name', required: true },
        { name: 'email', label: 'Email', type: 'email', required: true },
        { name: 'password', label: 'Temporary password (8+ characters)', type: 'text', required: true },
        { name: 'role', label: 'Role', type: 'select', options: ['CUSTOMER', 'ADMIN'], value: 'CUSTOMER' },
      ])
      if (v) save(() => api('/admin/users', { method: 'POST', body: v }), 'Account created')
    }
    view.querySelectorAll('select[data-user]').forEach((sel) =>
      sel.addEventListener('change', () => {
        if (sel.value === 'ADMIN' && !confirm('Give this person full admin access?')) { render(); return }
        save(() => api(`/admin/users/${sel.dataset.user}`, { method: 'PATCH', body: { role: sel.value } }), 'Role updated')
      }),
    )
  },

  async notify() {
    view.innerHTML = `<form class="card" id="nf" style="display:grid;gap:12px;max-width:560px"><h2 style="margin:0">Send an announcement</h2>
      <p class="muted" style="margin:0">Appears in every customer's notifications in the app.</p>
      <label>Title <input name="title" required maxlength="120"></label><label>Message <textarea name="body" required maxlength="1000"></textarea></label>
      <button>Send to all customers</button></form>`
    $('#nf').onsubmit = async (e) => {
      e.preventDefault()
      const f = new FormData(e.target)
      if (!confirm('Send this to every customer?')) return
      try { const r = await api('/admin/notifications', { method: 'POST', body: { title: f.get('title'), body: f.get('body') } }); toast(`Sent to ${r.sent} customers`); e.target.reset() } catch (err) { toast(err.message) }
    }
  },
}

async function render() {
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab))
  try { await (views[tab] || views.dashboard)() } catch (err) { view.innerHTML = `<p class="error">${esc(err.message)}</p>` }
}

function start() {
  $('#login').hidden = true
  $('#app').hidden = false
  render()
}

if (token) start()
else signOut()
