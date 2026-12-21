// Runner live location (Dipak, 2026-12-15).
// Runner side: one big "Share my location" card on the delivery screens. Once on, the phone sends where it is
// while the admin app is open (a web app can't send from the background), and keeps doing so on every visit.
// Owner side: the "Runners" page, a street map with each runner's last spot, today's trail and ticked drops.
import { api, canOpen, esc, getMe, isManager, isOwner, pageHead, phoneDigits, telLink, todayIST, view, icon } from '../lib.js'
import { lang } from './staff-lang.js'

// ---------------- Runner's phone ----------------

/** The opt-in is per login, so another runner signing in on the same phone is asked again. */
const onKey = () => `nnt_loc_on_${getMe().id || ''}`
const SEND_EVERY_MS = 45_000
const MOVE_M = 75

// [English, Hindi, Kannada]
const W = {
  shareTitle: ['Share my location', 'मेरी लोकेशन भेजें', 'ನನ್ನ ಸ್ಥಳ ಕಳುಹಿಸಿ'],
  shareWhy: ['So the office can tell customers where you are.', 'ताकि ऑफिस ग्राहक को बता सके कि आप कहाँ हैं।', 'ಗ್ರಾಹಕರಿಗೆ ನೀವು ಎಲ್ಲಿದ್ದೀರಿ ಎಂದು ಆಫೀಸ್ ಹೇಳಲು.'],
  shareOn: ['Location on', 'लोकेशन चालू', 'ಸ್ಥಳ ಆನ್ ಆಗಿದೆ'],
  sentAgo: ['Sent {x} min ago', '{x} मिनट पहले भेजा', '{x} ನಿಮಿಷ ಹಿಂದೆ ಕಳುಹಿಸಲಾಗಿದೆ'],
  sentNow: ['Sent just now', 'अभी भेजा', 'ಈಗ ಕಳುಹಿಸಲಾಗಿದೆ'],
  finding: ['Finding you…', 'ढूँढ रहे हैं…', 'ಹುಡುಕುತ್ತಿದೆ…'],
  keepOpen: ['Keep this app open on your deliveries.', 'डिलीवरी के समय यह ऐप खुला रखें।', 'ಡೆಲಿವರಿ ವೇಳೆ ಈ ಆ್ಯಪ್ ತೆರೆದಿಡಿ.'],
  stop: ['Stop', 'बंद करें', 'ನಿಲ್ಲಿಸಿ'],
  blocked: ['Location is blocked', 'लोकेशन बंद है', 'ಸ್ಥಳ ತಡೆಹಿಡಿಯಲಾಗಿದೆ'],
  blockedHow: ['Tap 🔒 next to the web address → Permissions → Location → Allow. Then tap Try again.', 'वेब पते के पास 🔒 दबाएँ → Permissions → Location → Allow. फिर दोबारा दबाएँ।', 'ವೆಬ್ ವಿಳಾಸದ ಪಕ್ಕ 🔒 ಒತ್ತಿ → Permissions → Location → Allow. ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ ಒತ್ತಿ.'],
  tryAgain: ['Try again', 'दोबारा', 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ'],
  gpsOff: ['Turn on the phone\'s Location (GPS)', 'फ़ोन की लोकेशन (GPS) चालू करें', 'ಫೋನ್‌ನ ಸ್ಥಳ (GPS) ಆನ್ ಮಾಡಿ'],
  preview: ['Runners see this card. It sends nothing from the owner\'s login.', '', ''],
}
const T = (k, x) => {
  const row = W[k] || [k]
  const i = { en: 0, hi: 1, kn: 2 }[lang()] ?? 0
  return (row[i] || row[0]).replace('{x}', x ?? '')
}

/** A login that runs deliveries (shop or community). The owner only previews the card. */
const isRunner = () => !isOwner() && (canOpen('delivery') || canOpen('cf_delivery'))
const wantsOn = () => { try { return localStorage.getItem(onKey()) === '1' } catch { return false } }
const setWant = (on) => { try { localStorage.setItem(onKey(), on ? '1' : '0') } catch {} }

const live = { watch: null, timer: null, fix: null, sentAt: 0, sentFix: null, state: 'off' } // state: off | finding | on | blocked | nogps

function metres(a, b) {
  const r = Math.PI / 180
  const x = (b.lng - a.lng) * r * Math.cos(((a.lat + b.lat) / 2) * r)
  const y = (b.lat - a.lat) * r
  return Math.sqrt(x * x + y * y) * 6371000
}

async function send(force = false) {
  const f = live.fix
  if (!f) return
  const due = Date.now() - live.sentAt >= SEND_EVERY_MS
  const moved = !live.sentFix || metres(live.sentFix, f) >= MOVE_M
  if (!force && !due && !moved) return
  live.sentAt = Date.now()
  live.sentFix = f
  try { await api('/admin/location', { method: 'POST', body: f }) } catch { live.sentAt = 0 }
  paintCard()
}

function setState(s) {
  live.state = s
  paintCard()
}

/** Starts watching the phone's location (asks for permission the first time). */
function startWatch() {
  if (!('geolocation' in navigator)) return setState('nogps')
  if (live.watch != null) return
  setState(live.fix ? 'on' : 'finding')
  live.watch = navigator.geolocation.watchPosition(
    (p) => {
      live.fix = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy) }
      live.state = 'on'
      send()
    },
    (err) => {
      stopWatch()
      setState(err.code === err.PERMISSION_DENIED ? 'blocked' : 'nogps')
    },
    { enableHighAccuracy: true, maximumAge: 20_000, timeout: 60_000 },
  )
  // Standing still sends no new readings, so repeat the last one about once a minute while the app is open.
  live.timer = setInterval(() => { if (document.visibilityState === 'visible') send() }, 15_000)
}
function stopWatch() {
  if (live.watch != null) navigator.geolocation.clearWatch(live.watch)
  clearInterval(live.timer)
  live.watch = null
  live.timer = null
}

/** On sign-out: stop sending, so the next login on this phone never sends this runner's spot (or theirs without asking). */
export function stopSharing() {
  stopWatch()
  live.fix = null
  live.sentAt = 0
  live.sentFix = null
  live.state = 'off'
}
/** On sign-in: a runner who switched sharing on before carries on without being asked again. */
export function resumeSharing() {
  if (isRunner() && wantsOn()) startWatch()
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && live.watch != null) send(true) })

/** The card at the top of the delivery screens. */
export function shareCard() {
  if (!isRunner() && !isOwner() && !isManager()) return ''
  return `<div id="loc-card">${cardInner()}</div>`
}
function cardInner() {
  if (isOwner() || isManager()) {
    return `<div class="s-loc off"><span class="s-loc-emoji" aria-hidden="true">📍</span><div><b>${esc(T('shareTitle'))}</b><small>${esc(T('preview'))}</small></div></div>`
  }
  const s = live.state
  if (s === 'blocked' || s === 'nogps') {
    return `<div class="s-loc bad"><span class="s-loc-emoji" aria-hidden="true">🚫</span><div><b>${esc(s === 'blocked' ? T('blocked') : T('gpsOff'))}</b>
      ${s === 'blocked' ? `<small>${esc(T('blockedHow'))}</small>` : ''}</div>
      <button type="button" class="s-loc-btn" data-loc="on">↻ ${esc(T('tryAgain'))}</button></div>`
  }
  if (s === 'on' || s === 'finding') {
    const mins = live.sentAt ? Math.floor((Date.now() - live.sentAt) / 60000) : null
    const when = s === 'finding' || mins === null ? T('finding') : mins < 1 ? T('sentNow') : T('sentAgo', mins)
    return `<div class="s-loc on"><span class="s-loc-emoji pulse" aria-hidden="true">📍</span><div><b>${esc(T('shareOn'))} ✓</b><small>${esc(when)} · ${esc(T('keepOpen'))}</small></div>
      <button type="button" class="s-loc-stop" data-loc="off">${esc(T('stop'))}</button></div>`
  }
  return `<button type="button" class="s-loc ask" data-loc="on"><span class="s-loc-emoji" aria-hidden="true">📍</span><div><b>${esc(T('shareTitle'))}</b><small>${esc(T('shareWhy'))}</small></div><span class="s-loc-go" aria-hidden="true">›</span></button>`
}
function paintCard() {
  const el = document.getElementById('loc-card')
  if (!el) return
  el.innerHTML = cardInner()
  el.querySelectorAll('[data-loc]').forEach((b) => (b.onclick = () => {
    if (b.dataset.loc === 'on') {
      setWant(true)
      live.state = 'off'
      startWatch()
    } else {
      setWant(false)
      stopWatch()
      live.fix = null
      live.sentAt = 0
      live.sentFix = null
      setState('off')
      api('/admin/location/stop', { method: 'POST' }).catch(() => {})
    }
  }))
}
/** Call after the delivery screen is drawn. */
export function bindShareCard() {
  if (isRunner() && wantsOn()) startWatch()
  paintCard()
}
// Keep "sent 2 min ago" honest while the screen stays open.
setInterval(() => { if (live.state === 'on') paintCard() }, 30_000)

// ---------------- Owner's map ----------------

const COLORS = ['#e8590c', '#1c7ed6', '#2f9e44', '#ae3ec9', '#f08c00', '#0c8599']
const TILE = 256
const wx = (lng, z) => ((lng + 180) / 360) * TILE * 2 ** z
const wy = (lat, z) => {
  const s = Math.sin((lat * Math.PI) / 180)
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * TILE * 2 ** z
}

/** A plain street map from OpenStreetMap tiles, sized to fit every point. No map library needed. */
function streetMap(el, runners) {
  const width = el.clientWidth || 340
  const height = el.clientHeight || 320
  const pts = runners.flatMap((r) => [
    ...(r.position ? [r.position] : []),
    ...r.trail.map(([lat, lng]) => ({ lat, lng })),
    ...r.drops.filter((d) => d.lat != null),
  ])
  if (!pts.length) { el.innerHTML = ''; return }
  const pad = 46
  let z = 16
  for (; z > 3; z--) {
    const xs = pts.map((p) => wx(p.lng, z)), ys = pts.map((p) => wy(p.lat, z))
    if (Math.max(...xs) - Math.min(...xs) <= width - pad * 2 && Math.max(...ys) - Math.min(...ys) <= height - pad * 2 - 40) break
  }
  const xs = pts.map((p) => wx(p.lng, z)), ys = pts.map((p) => wy(p.lat, z))
  const ox = (Math.max(...xs) + Math.min(...xs)) / 2 - width / 2
  // Pins and their name tags stand above the spot, so leave more room at the top.
  const oy = (Math.max(...ys) + Math.min(...ys)) / 2 - height / 2 - 20
  const px = (p) => [wx(p.lng, z) - ox, wy(p.lat, z) - oy]
  const n = 2 ** z
  let tiles = ''
  for (let tx = Math.floor(ox / TILE); tx <= Math.floor((ox + width) / TILE); tx++) {
    for (let ty = Math.floor(oy / TILE); ty <= Math.floor((oy + height) / TILE); ty++) {
      if (ty < 0 || ty >= n) continue
      const x = ((tx % n) + n) % n
      tiles += `<img class="rm-tile" alt="" src="https://tile.openstreetmap.org/${z}/${x}/${ty}.png" style="left:${tx * TILE - ox}px;top:${ty * TILE - oy}px" loading="lazy" referrerpolicy="strict-origin-when-cross-origin">`
    }
  }
  const lines = runners.map((r) => {
    const path = [...r.trail.map(([lat, lng]) => ({ lat, lng })), ...(r.position ? [r.position] : [])]
    return path.length > 1 ? `<polyline points="${path.map((p) => px(p).join(',')).join(' ')}" stroke="${r.color}" />` : ''
  }).join('')
  const drops = runners.flatMap((r) => r.drops.filter((d) => d.lat != null).map((d) => {
    const [x, y] = px(d)
    return `<span class="rm-drop" style="left:${x}px;top:${y}px;border-color:${r.color}" title="${esc(d.name)}">✓</span>`
  })).join('')
  const pins = runners.filter((r) => r.position).map((r) => {
    const [x, y] = px(r.position)
    return `<span class="rm-pin ${r.status}" style="left:${x}px;top:${y}px;--c:${r.color}"><b>${esc(r.name.trim().charAt(0).toUpperCase())}</b><i>${esc(r.name.split(' ')[0])}</i></span>`
  }).join('')
  el.innerHTML = `${tiles}<svg class="rm-lines" width="${width}" height="${height}">${lines}</svg>${drops}${pins}
    <a class="rm-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a>`
}

const timeText = (d) => new Date(d).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
const ago = (m) => (m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ${m % 60} min ago` : `${Math.floor(m / 1440)} days ago`)
/** live: sharing and heard from in the last 3 minutes; quiet: sharing but the app isn't open; off: stopped or never. */
const statusOf = (r) => (!r.position ? 'never' : r.sharing && r.position.minutesAgo <= 3 ? 'live' : r.sharing ? 'quiet' : 'off')
const mapsUrl = (p) => `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`

function runnerCard(r) {
  const p = r.position
  const last = r.drops[r.drops.length - 1]
  const badge = {
    live: `<span class="rm-badge live">● Live · ${ago(p?.minutesAgo ?? 0)}</span>`,
    quiet: `<span class="rm-badge quiet">App closed · last seen ${ago(p?.minutesAgo ?? 0)}</span>`,
    off: `<span class="rm-badge off">Stopped sharing · last seen ${ago(p?.minutesAgo ?? 0)}</span>`,
    never: `<span class="rm-badge off">Not shared yet</span>`,
  }[r.status]
  // Only a live pin is "right now"; an older one is sent as the last known spot with its time.
  const custText = p
    ? `${r.status === 'live'
      ? `Hi! Our runner ${r.name.split(' ')[0]} is here right now (${timeText(p.at)})`
      : `Hi! Our runner ${r.name.split(' ')[0]} was last seen here at ${timeText(p.at)} (${ago(p.minutesAgo)})`}: ${mapsUrl(p)}${last ? `\nLast delivery: ${timeText(last.at)}.` : ''}`
    : ''
  return `<div class="card rm-runner" style="--c:${r.color}">
    <div class="rm-head"><span class="rm-dot">${esc(r.name.trim().charAt(0).toUpperCase())}</span><div><h3>${esc(r.name)}</h3>${badge}</div></div>
    ${r.status === 'never' ? `<p class="muted">Ask ${esc(r.name.split(' ')[0])} to open their deliveries in the admin app and tap <b>${icon('pin')} Share my location</b> once.</p>` : ''}
    <div class="rm-facts">
      ${last ? `<div><span>Last drop</span><b>✓ ${esc(last.name)}</b><small>${timeText(last.at)}</small></div>` : ''}
      <div><span>Drops today</span><b>${r.drops.length}</b></div>
    </div>
    ${r.drops.length > 1 ? `<details class="rm-list"><summary>Today's drops</summary><ol>${r.drops.map((d) => `<li><b>${esc(d.name)}</b> <span>${timeText(d.at)}</span></li>`).join('')}</ol></details>` : ''}
    <div class="rm-actions">
      ${p ? `<a class="btn ghost small" href="${mapsUrl(p)}" target="_blank" rel="noopener">${icon('nav')} Google Maps</a>` : ''}
      ${phoneDigits(r.phone) ? `<a class="btn ghost small" href="${telLink(r.phone)}">${icon('phone')} Call ${esc(r.name.split(' ')[0])}</a>` : ''}
      ${p ? `<a class="btn ghost small" href="https://wa.me/?text=${encodeURIComponent(custText)}" target="_blank" rel="noopener">${icon('message')} ${r.status === 'live' ? 'Send to customer' : 'Send last spot to customer'}</a>` : ''}
    </div>
  </div>`
}

let timer = null
export async function runnersPage() {
  clearInterval(timer)
  const draw = async () => {
    if (location.hash !== '#/runners') return clearInterval(timer)
    const d = await api(`/admin/runners?date=${todayIST()}`)
    const runners = d.runners.map((r, i) => ({ ...r, color: COLORS[i % COLORS.length], status: statusOf(r) }))
    const anySpot = runners.some((r) => r.position)
    view().innerHTML = `${pageHead('Where are my runners', 'Updates every 30 seconds. A runner\'s phone sends only while the admin app is open on it, so a closed app shows the last spot and when.')}
      ${anySpot ? `<div class="rm-map" id="rm-map"></div>` : ''}
      ${runners.length ? `<div class="rm-runners">${runners.map(runnerCard).join('')}</div>`
        : `<div class="card"><p>No delivery logins yet. Add one in Staff logins with the Delivery or Community delivery section.</p></div>`}`
    if (anySpot) streetMap(document.getElementById('rm-map'), runners)
  }
  await draw()
  timer = setInterval(() => draw().catch(() => {}), 30_000)
}
