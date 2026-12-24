// Shared helpers for the admin app: API calls, formatting, forms, icons and small charts.

export const $ = (sel, el = document) => el.querySelector(sel)
export const $$ = (sel, el = document) => [...el.querySelectorAll(sel)]
export const view = () => $('#view')

const TOKEN_KEY = 'nnt_admin_token'
let token = ''
try { token = localStorage.getItem(TOKEN_KEY) || '' } catch {}
export const getToken = () => token
export function setToken(t) {
  token = t
  try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY) } catch {}
}

/** Who is signed in: the owner (ADMIN) sees everything, staff only their sections. */
let me = { role: 'ADMIN', access: [] }
export const setMe = (m) => { me = m }
export const getMe = () => me
export const isOwner = () => me.role === 'ADMIN'
/** A manager staff login: purchasing, stock, kitchen and community planning, with the full (not simple) screens. */
export const isManager = () => !isOwner() && (me.access || []).includes('manager')
/** The one owner who controls logins and access. */
export const isSuperAdmin = () => isOwner() && !!me.isSuperAdmin
export const canOpen = (area) => (area === 'super' ? isSuperAdmin() : isOwner() || (me.access || []).includes(area))
/** A customer's name, linked to their customer page for the owner only (staff can't open it). */
export const customerName = (c) => (isOwner() ? `<a href="#/customer/${esc(c.id)}">${esc(c.name)}</a>` : esc(c.name))

let onSignedOut = () => {}
export const whenSignedOut = (fn) => { onSignedOut = fn }

// ---- Formatting ----

export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
export const rupees = (paise) => `₹${(Number(paise || 0) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
/** Short money for chart labels: ₹12.4k, ₹1.2L. */
export const rupeesShort = (paise) => {
  const r = Number(paise || 0) / 100
  if (r >= 100000) return `₹${(r / 100000).toFixed(r >= 1000000 ? 0 : 1)}L`
  if (r >= 1000) return `₹${(r / 1000).toFixed(r >= 10000 ? 0 : 1)}k`
  return `₹${Math.round(r)}`
}
export const toPaise = (r) => Math.round(parseFloat(r || '0') * 100)
/** Selling prices are always whole rupees: 53.26 → 5300 paise. */
export const toPricePaise = (r) => Math.round(parseFloat(r || '0') || 0) * 100
/** A price for a form field, in whole rupees. */
export const priceInput = (paise) => (paise == null || paise === '' ? '' : Math.round(Number(paise) / 100))
const asDate = (d) => new Date(d.length === 10 ? d + 'T00:00:00' : d)
export const fmtDate = (d) => (d ? asDate(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '')
export const fmtDay = (d) => (d ? asDate(d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }) : '')
export const fmtTime = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '')
export const pill = (on, yes = 'Live', no = 'Hidden') => `<span class="pill ${on ? 'on' : 'off'}">${on ? yes : no}</span>`
export const dayName = (d) => (d === 'DAILY' ? 'Every day' : d ? d.charAt(0) + d.slice(1).toLowerCase() + 's' : '')
export const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`

/** Today in India as YYYY-MM-DD, and date arithmetic on such strings. */
export const todayIST = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10)
export const addDays = (date, n) => {
  const d = new Date(date + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

const STATUS_LABELS = {
  PENDING: 'New', CONFIRMED: 'Confirmed', READY_FOR_DELIVERY: 'Packed', IN_DELIVERY: 'On the way', DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled', SCHEDULED: 'To deliver', MISSED: 'Missed', ACTIVE: 'Active', PAUSED: 'Paused', EXPIRED: 'Ended',
  SETTLED: 'Paid', PARTIAL: 'Part paid', UNSETTLED: 'Unpaid',
}
export const statusLabel = (s) => STATUS_LABELS[s] || s
export const statusPill = (s) => `<span class="pill s-${esc(String(s).toLowerCase())}">${esc(statusLabel(s))}</span>`

// ---- Contact links ----

/** Indian numbers as +91XXXXXXXXXX digits for tel: and wa.me links. */
export function phoneDigits(phone) {
  const d = String(phone || '').replace(/\D/g, '')
  if (d.length === 10) return '91' + d
  if (d.length === 11 && d.startsWith('0')) return '91' + d.slice(1)
  return d
}
export const telLink = (phone) => (phoneDigits(phone) ? `tel:+${phoneDigits(phone)}` : '')
export const waLink = (phone, text) => (phoneDigits(phone) ? `https://wa.me/${phoneDigits(phone)}?text=${encodeURIComponent(text)}` : '')
// Google Maps: the GPS pin when the customer shared one; else only the road parts of the typed
// address (house names and numbers stop Maps finding it) plus area, city and PIN. Same rules as
// backend/src/maps.ts, which builds the links in the shared Delivery run PDF.
const ROAD = /\b(cross|main|road|rd|street|st|lane|ln|layout|nagar|block|stage|phase|sector|colony|extension|extn|circle|avenue|marg|halli|palya|pura|puram|garden|park|town)\b/i
const LANDMARK = /^(opp|opposite|near|nr|behind|beside|next to|above|below|in front of)\b/i
const HOUSE = /^(no|door no|flat|flat no|house no|h ?no|#)\.?\s*[\w/-]+\s*/i
export function mapsPlace(a, area = '') {
  if (!a) return ''
  const lat = a.lat == null || a.lat === '' ? NaN : Number(a.lat)
  const lng = a.lng == null || a.lng === '' ? NaN : Number(a.lng)
  if (Number.isFinite(lat) && Number.isFinite(lng)) return `${lat},${lng}`
  const roads = [a.line1, a.line2].filter(Boolean).join(',').split(/[,\n]+/)
    .map((p) => p.trim().replace(HOUSE, '').trim())
    .filter((p) => p && ROAD.test(p) && !LANDMARK.test(p))
    .slice(0, 3)
  const city = (a.city || '').trim()
  return [...roads, area && area.toLowerCase() !== city.toLowerCase() ? area : '', [city, a.pin].filter(Boolean).join(' ')].filter(Boolean).join(', ')
}
/** Turn-by-turn directions to an address in Google Maps. */
export function mapsLink(a, area = '') {
  const place = mapsPlace(a, area)
  return place ? `https://www.google.com/maps/dir/?${new URLSearchParams({ api: '1', destination: place, travelmode: 'driving' })}` : ''
}
export const addressText = (a) => (a ? [a.line1, a.line2, a.city, a.pin].filter(Boolean).join(', ') : '')

/** Call / WhatsApp buttons for a phone number. */
export function contactButtons(phone, waText = '') {
  if (!phoneDigits(phone)) return '<span class="muted">No phone</span>'
  return `<a class="btn small ghost" href="${telLink(phone)}">${icon('phone')} Call</a>
    <a class="btn small ghost" href="${waLink(phone, waText)}" target="_blank" rel="noopener">${icon('message')} WhatsApp</a>`
}

// ---- API ----

export async function api(path, { method = 'GET', body, form } = {}) {
  const headers = { Authorization: `Bearer ${token}` }
  if (body) headers['Content-Type'] = 'application/json'
  let res
  try {
    res = await fetch(`/api${path}`, { method, headers, body: form ?? (body ? JSON.stringify(body) : undefined) })
  } catch {
    throw new Error("Can't reach the server. Check your internet connection.")
  }
  if (res.status === 204) return null
  const json = await res.json().catch(() => ({}))
  if (res.status === 401) { onSignedOut(); throw new Error('Please sign in again.') }
  if (!res.ok) throw new Error(json.error?.message || `Error ${res.status}`)
  return json.data
}

/** A picture behind the sign-in (delivery photos): fetched with the token, shown from a blob link. */
const imageCache = new Map()
export function authImage(path) {
  if (!imageCache.has(path)) {
    imageCache.set(path, fetch(`/api${path}`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(`Photo ${r.status}`))))
      .then((b) => URL.createObjectURL(b))
      .catch((e) => { imageCache.delete(path); throw e }))
  }
  return imageCache.get(path)
}
/** Fills every <img data-auth-src> under root. */
export function loadAuthImages(root = document) {
  root.querySelectorAll('img[data-auth-src]').forEach((img) => {
    authImage(img.dataset.authSrc).then((u) => { img.src = u }).catch(() => img.classList.add('broken'))
  })
}

/** Downloads a CSV (or any file) from an admin endpoint that needs the sign-in token. */
export async function download(path, fallbackName) {
  const res = await fetch(`/api${path}`, { headers: { Authorization: `Bearer ${token}` } })
  if (!res.ok) throw new Error(`Download failed (${res.status})`)
  const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1] || fallbackName
  const url = URL.createObjectURL(await res.blob())
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Whether this browser can hand a PDF file to the phone's share sheet (WhatsApp and so on). */
export const canSharePdf = () => {
  try {
    return !!navigator.canShare && !!window.File && navigator.canShare({ files: [new File([''], 'x.pdf', { type: 'application/pdf' })] })
  } catch {
    return false
  }
}

/** The "Share PDF" button for a page header (kitchen sheet, delivery run). */
export const sharePdfButton = (id) =>
  `<button class="ghost" id="${id}">${icon(canSharePdf() ? 'share' : 'download')} <span>${canSharePdf() ? 'Share PDF' : 'Download PDF'}</span></button>`

/**
 * Wires a Share PDF button to an admin PDF endpoint. The PDF is fetched as soon as the page shows,
 * because phones only open the share sheet straight from a tap: waiting for the download inside the
 * tap made them refuse it (same as invoices). Where files can't be shared, the PDF is downloaded.
 */
export function bindSharePdf(id, path, fileName, title) {
  const btn = document.getElementById(id)
  if (!btn) return
  const sharing = canSharePdf()
  const label = btn.querySelector('span')
  const idle = sharing ? 'Share PDF' : 'Download PDF'
  let file = null
  // The button stays off until the PDF is here, so a tap always opens the share sheet straight away.
  const load = () => {
    btn.disabled = true
    label.textContent = 'Preparing PDF…'
    fetch(`/api${path}`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' })
      .then(async (res) => {
        if (res.status === 401) { onSignedOut(); throw new Error('Please sign in again.') }
        if (!res.ok) throw new Error(`Couldn't make the PDF (${res.status}). Tap Try again.`)
        file = new File([await res.blob()], fileName, { type: 'application/pdf' })
        label.textContent = idle
      })
      .catch((err) => {
        label.textContent = 'Try again'
        toast(err.message || "Couldn't make the PDF")
      })
      .finally(() => { btn.disabled = false })
  }
  load()
  btn.onclick = async () => {
    if (!file) return load()
    try {
      if (sharing) {
        await navigator.share({ files: [file], title })
      } else {
        const url = URL.createObjectURL(file)
        const a = Object.assign(document.createElement('a'), { href: url, download: fileName })
        document.body.append(a)
        a.click()
        a.remove()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
      }
    } catch (err) {
      if (err?.name !== 'AbortError') {
        toast(err?.name === 'NotAllowedError' ? 'Your phone blocked sharing. Tap Share PDF again.' : err.message || 'Could not share the PDF')
      }
    }
  }
}

// ---- Feedback ----

export function toast(msg) {
  const t = $('#toast')
  t.textContent = msg
  t.classList.add('show')
  clearTimeout(toast.timer)
  toast.timer = setTimeout(() => t.classList.remove('show'), 2600)
}

let rerender = () => {}
export const setRerender = (fn) => { rerender = fn }
export const refresh = () => rerender()

export async function save(fn, msg = 'Saved') {
  try { await fn(); toast(msg); refresh() } catch (err) { toast(err.message) }
}

// ---- Dialog forms ----

/** fields: [{ name, label, type, value, options, help }]; resolves with the values, or null if cancelled. */
export function openForm(title, fields, submitLabel = 'Save') {
  const dialog = $('#dialog')
  const form = $('#dialog-form')
  form.innerHTML = `<div class="dialog-head"><h3>${esc(title)}</h3><button value="cancel" class="icon-btn" formnovalidate aria-label="Close">${icon('x')}</button></div>
    <div class="dialog-body">${fields.map(fieldHtml).join('')}</div>
    <p class="error" id="dialog-error"></p><div class="dialog-actions"><button value="cancel" class="ghost" formnovalidate>Cancel</button><button value="ok">${esc(submitLabel)}</button></div>`
  form.querySelectorAll('[data-gallery]').forEach(bindGallery)
  form.querySelectorAll('input[type=file][data-target]').forEach((input) => {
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
        if (f.type === 'checks') values[f.name] = $$(`[name="${f.name}"]:checked`, form).map((c) => c.value)
        else if (f.type === 'gallery') values[f.name] = JSON.parse(form.querySelector(`[name="${f.name}"]`).value || '[]')
        else if (f.type === 'checkbox') values[f.name] = form.querySelector(`[name="${f.name}"]`).checked
        else if (f.type !== 'file' && f.type !== 'note' && f.type !== 'section' && f.type !== 'html') values[f.name] = form.querySelector(`[name="${f.name}"]`).value
      }
      resolve(values)
    })
  })
}

export function fieldHtml(f) {
  const v = esc(f.value ?? '')
  const help = f.help ? `<span class="help">${esc(f.help)}</span>` : ''
  if (f.type === 'note') return `<p class="muted">${esc(f.label)}</p>`
  if (f.type === 'section') return `<h4 class="form-section">${esc(f.label)}</h4>`
  if (f.type === 'html') return f.html
  if (f.type === 'textarea' && f.maxlength) return `<label>${esc(f.label)}<textarea name="${f.name}" maxlength="${f.maxlength}" rows="${f.rows || 3}" ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ''}>${v}</textarea>${help}</label>`
  if (f.type === 'textarea') return `<label>${esc(f.label)}<textarea name="${f.name}">${v}</textarea>${help}</label>`
  if (f.type === 'select') {
    const opts = f.options.map((o) => (typeof o === 'string' ? { value: o, label: statusLabel(o) === o ? o : statusLabel(o) } : o))
    return `<label>${esc(f.label)}<select name="${f.name}">${opts.map((o) => `<option value="${esc(o.value)}" ${o.value === f.value ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>${help}</label>`
  }
  if (f.type === 'checkbox') return `<label class="check"><input type="checkbox" name="${f.name}" ${f.value ? 'checked' : ''}/> <span>${esc(f.label)}</span></label>`
  if (f.type === 'checks') return `<fieldset><legend>${esc(f.label)}</legend><div class="checks">${f.options.map((o) => `<label class="check"><input type="checkbox" name="${f.name}" value="${esc(o.value)}" ${f.value?.includes(o.value) ? 'checked' : ''}/> <span>${esc(o.label)}</span></label>`).join('') || '<span class="muted">Nothing to choose yet</span>'}</div></fieldset>`
  if (f.type === 'gallery') {
    return `<fieldset class="gallery" data-gallery="${f.name}"><legend>${esc(f.label)}</legend>
      <input type="hidden" name="${f.name}" value="${esc(JSON.stringify(f.value || []))}">
      <div class="gallery-list"></div>
      <div class="gallery-add">
        <label class="gallery-upload">${icon('plus')} Upload photos<input type="file" accept="image/*" multiple hidden data-gallery-upload></label>
        <input type="url" placeholder="or paste an image link" data-gallery-link aria-label="Image link"><button type="button" class="small ghost" data-gallery-add-link>Add</button>
      </div>${help}</fieldset>`
  }
  if (f.type === 'image') return `<label>${esc(f.label)}<input name="${f.name}" value="${v}" placeholder="https://… or upload below" /></label><label>Upload image<input type="file" accept="image/*" data-target="${f.name}" /></label>`
  const extra = [f.maxlength && `maxlength="${f.maxlength}"`, f.pattern && `pattern="${esc(f.pattern)}"`, f.inputmode && `inputmode="${esc(f.inputmode)}"`, f.list && `list="${f.name}-options"`, f.min != null && `min="${f.min}"`, f.placeholder && `placeholder="${esc(f.placeholder)}"`].filter(Boolean).join(' ')
  const datalist = f.list ? `<datalist id="${f.name}-options">${f.list.map((o) => `<option value="${esc(o)}">`).join('')}</datalist>` : ''
  return `<label>${esc(f.label)}<input name="${f.name}" type="${f.type || 'text'}" value="${v}" ${f.required ? 'required' : ''} ${f.step ? `step="${f.step}"` : ''} ${extra}/>${datalist}${help}</label>`
}

/**
 * Photo list editor (type 'gallery'): upload several photos, reorder them (the first is the main
 * photo customers see on cards), give each a short description for screen readers and search, remove.
 * The list lives as JSON in the hidden input, so openForm reads it like any other field.
 */
function bindGallery(root) {
  const hidden = root.querySelector('input[type=hidden]')
  const listEl = root.querySelector('.gallery-list')
  let items = JSON.parse(hidden.value || '[]')
  const sync = () => { hidden.value = JSON.stringify(items) }
  const render = () => {
    sync()
    listEl.innerHTML = items.length
      ? items.map((img, i) => `<div class="gallery-item" data-i="${i}">
          <div class="gallery-thumb"><img src="${esc(img.url)}" alt="">${i === 0 ? '<span class="gallery-main">Main</span>' : ''}</div>
          <input value="${esc(img.alt || '')}" placeholder="What the photo shows" aria-label="Photo ${i + 1} description" data-alt>
          <div class="gallery-actions">
            <button type="button" class="icon-btn" data-move="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move earlier">${icon('left')}</button>
            <button type="button" class="icon-btn" data-move="1" ${i === items.length - 1 ? 'disabled' : ''} aria-label="Move later">${icon('right')}</button>
            <button type="button" class="icon-btn" data-drop aria-label="Remove photo">${icon('x')}</button>
          </div></div>`).join('')
      : '<p class="muted">No photos yet. The first photo you add is the main one.</p>'
  }
  listEl.addEventListener('input', (e) => {
    const row = e.target.closest('[data-i]')
    if (row && e.target.matches('[data-alt]')) { items[Number(row.dataset.i)].alt = e.target.value; sync() }
  })
  listEl.addEventListener('click', (e) => {
    const btn = e.target.closest('button')
    const row = btn?.closest('[data-i]')
    if (!row) return
    const i = Number(row.dataset.i)
    if (btn.hasAttribute('data-drop')) items = items.filter((_, k) => k !== i)
    else {
      const j = i + Number(btn.dataset.move)
      if (j < 0 || j >= items.length) return
      ;[items[i], items[j]] = [items[j], items[i]]
    }
    render()
  })
  root.querySelector('[data-gallery-upload]').addEventListener('change', async (e) => {
    const files = [...e.target.files]
    e.target.value = ''
    let added = 0
    for (const file of files) {
      const fd = new FormData()
      fd.append('file', file)
      try {
        const up = await api('/admin/uploads', { method: 'POST', form: fd })
        items.push({ url: up.url, alt: '' })
        added++
        render()
      } catch (err) { $('#dialog-error').textContent = `${file.name}: ${err.message}` }
    }
    if (added) toast(added === 1 ? 'Photo uploaded. Save to keep it.' : `${added} photos uploaded. Save to keep them.`)
  })
  const link = root.querySelector('[data-gallery-link]')
  const addLink = () => {
    const url = link.value.trim()
    if (!/^https?:\/\//i.test(url)) return toast('Paste a full link starting with https://')
    items.push({ url, alt: '' })
    link.value = ''
    render()
  }
  root.querySelector('[data-gallery-add-link]').onclick = addLink
  link.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addLink() } })
  render()
}

/** A confirm() that works in installed apps too. */
export const ask = (msg) => window.confirm(msg)

// ---- Page bits ----

export function pageHead(title, sub = '', actions = '') {
  return `<div class="page-head"><div><h1>${esc(title)}</h1>${sub ? `<p class="muted">${sub}</p>` : ''}</div>${actions ? `<div class="actions">${actions}</div>` : ''}</div>`
}

export function empty(text, name = 'heart') {
  return `<div class="empty"><span aria-hidden="true">${icon(name)}</span><p>${esc(text)}</p></div>`
}

export function stat(label, value, note = '', tone = '') {
  return `<div class="stat ${tone}"><span class="stat-label">${esc(label)}</span><b>${value}</b>${note ? `<span class="stat-note">${note}</span>` : ''}</div>`
}

/** A day picker: ‹ date › with Today / Tomorrow shortcuts. */
export function datePicker(id, value) {
  const t = todayIST()
  const tag = value === t ? 'Today' : value === addDays(t, 1) ? 'Tomorrow' : value === addDays(t, -1) ? 'Yesterday' : ''
  return `<div class="date-picker" id="${id}">
    <button class="icon-btn" data-step="-1" aria-label="Previous day">${icon('left')}</button>
    <label class="date-label"><span>${tag ? `<b>${tag}</b> · ` : ''}${fmtDay(value)}</span><input type="date" value="${value}" aria-label="Pick a date"></label>
    <button class="icon-btn" data-step="1" aria-label="Next day">${icon('right')}</button></div>`
}
export function bindDatePicker(id, value, onChange) {
  const root = $(`#${id}`)
  root.querySelectorAll('[data-step]').forEach((b) => (b.onclick = () => onChange(addDays(value, Number(b.dataset.step)))))
  root.querySelector('input').onchange = (e) => e.target.value && onChange(e.target.value)
}

/**
 * Simple vertical bar chart (inline SVG). points: [{ label, value, title }]. Bars share one colour;
 * the newest bar can be highlighted. Values are labelled on hover via <title>.
 */
export function barChart(points, { height = 160, format = rupeesShort, highlightLast = false } = {}) {
  if (!points.length) return ''
  const max = Math.max(1, ...points.map((p) => p.value))
  const w = 100 / points.length
  const gap = Math.min(1.2, w * 0.25)
  const nice = niceMax(max)
  const bars = points
    .map((p, i) => {
      const h = (p.value / nice) * 100
      const cls = highlightLast && i === points.length - 1 ? 'bar now' : 'bar'
      return `<rect class="${cls}" x="${i * w + gap / 2}%" y="${100 - h}%" width="${w - gap}%" height="${h}%" rx="2"><title>${esc(p.title ?? `${p.label}: ${format(p.value)}`)}</title></rect>`
    })
    .join('')
  const step = Math.max(1, Math.ceil(points.length / 7))
  const labels = points.map((p, i) => (i % step === 0 || i === points.length - 1 ? `<span style="left:${(i + 0.5) * w}%">${esc(p.label)}</span>` : '')).join('')
  return `<div class="chart" style="--h:${height}px">
    <div class="chart-grid"><span>${format(nice)}</span><span>${format(nice / 2)}</span><span>0</span></div>
    <svg class="chart-svg" preserveAspectRatio="none" role="img" aria-label="Bar chart">${bars}</svg>
    <div class="chart-x">${labels}</div></div>`
}
function niceMax(v) {
  const p = Math.pow(10, Math.floor(Math.log10(v)))
  const n = v / p
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p
}

/** Horizontal bars for ranked lists (top dishes, areas). rows: [{ label, value, note }] */
export function rankBars(rows, format = rupees) {
  const max = Math.max(1, ...rows.map((r) => r.value))
  return `<ol class="rank">${rows
    .map((r) => `<li><div class="rank-top"><span>${esc(r.label)}</span><b>${format(r.value)}</b></div>
      <div class="rank-track"><div class="rank-fill" style="width:${Math.max(2, (r.value / max) * 100)}%"></div></div>${r.note ? `<span class="muted">${esc(r.note)}</span>` : ''}</li>`)
    .join('')}</ol>`
}

// ---- Icons (Feather-style line icons) ----

const ICONS = {
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/><line x1="9" y1="7" x2="16" y2="7"/><line x1="9" y1="11" x2="14" y2="11"/>',
  cart: '<circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/>',
  archive: '<polyline points="21 8 21 21 3 21 3 8"/><rect x="1" y="3" width="22" height="5"/><line x1="10" y1="12" x2="14" y2="12"/>',
  staff: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="11" r="2.5"/><path d="M5.5 17c.6-1.8 2-2.8 3.5-2.8s2.9 1 3.5 2.8"/><line x1="15" y1="10" x2="19" y2="10"/><line x1="15" y1="14" x2="18" y2="14"/>',
  home: '<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
  orders: '<path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/><line x1="8" y1="11" x2="16" y2="11"/><line x1="8" y1="15" x2="13" y2="15"/>',
  bowl: '<path d="M3 11h18a9 9 0 0 1-18 0z"/><path d="M8 7.5c0-1.5 1-2 1-3.5M12 7.5c0-1.5 1-2 1-3.5M16 7.5c0-1.5 1-2 1-3.5"/>',
  truck: '<rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/>',
  card: '<rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
  users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  chart: '<line x1="12" y1="20" x2="12" y2="10"/><line x1="18" y1="20" x2="18" y2="4"/><line x1="6" y1="20" x2="6" y2="16"/>',
  box: '<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/>',
  layers: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
  tag: '<path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/>',
  pin: '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
  heart: '<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>',
  bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
  more: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/>',
  phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>',
  nav: '<polygon points="3 11 22 2 13 21 11 13 3 11"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  message: '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>',
  printer: '<polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
  install: '<rect x="5" y="2" width="14" height="20" rx="2"/><polyline points="9 11 12 14 15 11"/><line x1="12" y1="6" x2="12" y2="14"/>',
  left: '<polyline points="15 18 9 12 15 6"/>',
  right: '<polyline points="9 18 15 12 9 6"/>',
  x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  alert: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>',
  globe: '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>',
  external: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>',
  search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  rupee: '<path d="M6 3h12M6 8h12M6 13l8.5 8M6 13h3a5 5 0 0 0 0-10"/>',
  gift: '<polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5"/><line x1="12" y1="22" x2="12" y2="7"/><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/>',
  invoice: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/>',
  pause: '<rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>',
  skip: '<polygon points="5 4 15 12 5 20 5 4"/><line x1="19" y1="5" x2="19" y2="19"/>',
}
export const icon = (name) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`
