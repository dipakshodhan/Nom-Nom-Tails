// Simple staff screens: big text, pictures, one clear button per job, in English, Hindi or Kannada (views/staff-lang.js).
// Runners never collect money (Dipak), so these screens show no amounts and record no payments.
// Staff logins always get these for Kitchen, Deliveries, Production and Packing; the owner can peek with "Staff view".
import { $, addDays, addressText, api, authImage, bindSharePdf, canOpen, esc, isManager, isOwner, loadAuthImages, mapsLink, phoneDigits, refresh, telLink, toast, todayIST, view, waLink } from '../lib.js'
import { celebrate, pawBurst, pawIcon, puppy } from '../fx.js'
import { popSound, setSound, soundOn } from '../sound.js'
import { bindShareCard, shareCard } from './runners.js'
import { qty } from './cf-lib.js'
import { LANGS, LOCALE, dayLabel, foodWord, lang, monthWord, setLang, t, timeLabel } from './staff-lang.js'

const PREVIEW_KEY = 'nnt_staff_view'
/** Staff always; the owner only while previewing the staff view. */
export const simpleOn = () => {
  if (!isOwner() && !isManager()) return true
  try { return localStorage.getItem(PREVIEW_KEY) === '1' } catch { return false }
}
/** The owner's switch between the full page and what staff see. */
export const viewSwitch = () =>
  isOwner() || isManager() ? `<button class="ghost s-switch" id="view-switch">${simpleOn() ? '↩ Full view' : '👀 Staff view'}</button>` : ''
export function bindViewSwitch() {
  const b = document.getElementById('view-switch')
  if (!b) return
  b.onclick = () => {
    try { localStorage.setItem(PREVIEW_KEY, simpleOn() ? '0' : '1') } catch {}
    refresh()
  }
}

// ---- Shared bits ----

const kgText = (n) => `${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 1 })}`
const gramsText = (g, unit) => {
  if (unit === 'ml') return g >= 1000 ? `${kgText(g / 1000)} L` : `${Math.round(g)} ml`
  return g >= 1000 ? `${kgText(g / 1000)} kg` : `${Math.round(g)} g`
}

/** There is no chicken-wing emoji, so wing tips get a small drawn one in the same style. */
const WING_ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -1 66 66" width="1em" height="1em" class="s-ico" aria-hidden="true"><path d="M42 40 61 24 50 52z" fill="#C4621F" stroke="#A9521A" stroke-width="3" stroke-linejoin="round"/><path d="M15 16 25 42 45 46" fill="none" stroke="#A9521A" stroke-width="19" stroke-linecap="round" stroke-linejoin="round"/><path d="M15 16 25 42 45 46" fill="none" stroke="#DE8130" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/><path d="M11 18 20 40M28 37l14 3" fill="none" stroke="#F5B66C" stroke-width="3.5" stroke-linecap="round"/><circle cx="8" cy="5.5" r="4" fill="#FFF3DD" stroke="#D8C3A0" stroke-width="1.2"/><circle cx="4.5" cy="9.5" r="3.6" fill="#FFF3DD" stroke="#D8C3A0" stroke-width="1.2"/><path d="M7 9l4 5" stroke="#FFF3DD" stroke-width="4.5" stroke-linecap="round"/><path d="M17 28l2-1M33 46l1 2M38 47l1 2" stroke="#A9521A" stroke-width="1.8" stroke-linecap="round"/></svg>'

/** A picture for an ingredient, so the name doesn't have to be read. */
export function foodEmoji(name) {
  const n = String(name).toLowerCase()
  const pick = [
    [/water/, '💧'], [/wing/, WING_ICON], [/chicken|meat|mutton/, '🍗'], [/egg/, '🥚'], [/fish/, '🐟'], [/rice/, '🍚'], [/pumpkin/, '🎃'],
    [/carrot/, '🥕'], [/spinach|greens|palak|leaf|beans/, '🥬'], [/sweet potato/, '🍠'], [/potato/, '🥔'], [/oil|ghee/, '🫗'],
    [/turmeric|haldi|salt|spice|powder|calcium|supplement/, '🧂'], [/curd|milk|paneer/, '🥛'], [/ragi|oats|millet|dal|lentil/, '🌾'], [/veg/, '🥦'],
  ]
  return pick.find(([re]) => re.test(n))?.[1] ?? '🥄'
}
/** English name, with the word in the staff's language under it when we know it. */
const foodName = (name) => {
  const w = foodWord(name)
  return `${esc(name)}${w ? `<small class="s-local">${esc(w)}</small>` : ''}`
}

/** Ticks kept on this phone only (what's weighed, which bag is packed, which pot is done). */
function ticks(scope, date) {
  const key = `nnt_tick_${scope}_${date}`
  let set
  try { set = new Set(JSON.parse(localStorage.getItem(key) || '[]')) } catch { set = new Set() }
  return {
    has: (id) => set.has(String(id)),
    toggle(id) {
      id = String(id)
      set.has(id) ? set.delete(id) : set.add(id)
      try { localStorage.setItem(key, JSON.stringify([...set])) } catch {}
    },
  }
}

/** English / हिंदी / ಕನ್ನಡ: picking one reloads, so the menu changes language too. */
const langSwitch = (guide) => `<div class="s-lang" role="group" aria-label="Language"><button type="button" class="s-sound" id="s-sound" aria-label="Sound" aria-pressed="${soundOn()}">${soundOn() ? '🔊' : '🔇'}</button>${guide ? `<button type="button" class="s-help" data-help="${guide}">❓ ${esc(t('help'))}</button>` : ''}${LANGS.map(([c, label]) => `<button type="button" class="${c === lang() ? 'on' : ''}" data-lang="${c}" lang="${c}">${label}</button>`).join('')}</div>`
function bindLang() {
  const snd = document.getElementById('s-sound')
  if (snd) snd.onclick = () => {
    setSound(!soundOn())
    snd.textContent = soundOn() ? '🔊' : '🔇'
    snd.setAttribute('aria-pressed', String(soundOn()))
    popSound()
  }
  view().querySelectorAll('[data-lang]').forEach((b) => (b.onclick = () => {
    if (b.dataset.lang === lang()) return
    setLang(b.dataset.lang)
    location.reload()
  }))
}

let pupShown = false
/** Page title, and the puppy with a thank-you line: community staff feed streeties, shop staff feed furbabies. */
const head = (emoji, title, sub = '', mission = 'shop', { impact = '', guide = '' } = {}) => `${langSwitch(guide)}<div id="s-att">${attHtml()}</div><div class="s-head"><span class="s-head-emoji" aria-hidden="true">${emoji}</span>
  <div><h1>${esc(title)}</h1>${sub ? `<p>${esc(sub)}</p>` : ''}</div>${viewSwitch()}</div>
  <div class="s-mission">${puppy({ size: 56, peek: true, cls: pupShown ? '' : 'pup-peek-in' })}<p>${impact ? `<b>${esc(impact)}</b>` : ''}${esc(t(mission === 'cf' ? 'missionCf' : 'missionShop'))}</p></div>`

/**
 * Runner and packing pages (Dipak 2026-12-21: too much before the work): only the title and Help on top, so the
 * first thing on the phone is the job. Language, sound, attendance, other days and the thank-you line go to the bottom.
 */
const top = (emoji, title, guide) => `<div class="s-top"><span aria-hidden="true">${emoji}</span><h1>${esc(title)}</h1><button type="button" class="s-help" data-help="${guide}">❓ ${esc(t('help'))}</button>${viewSwitch()}</div>`
const tail = (date, first, mission, impact = '') => `<div class="s-tail"><h3 class="s-sub">⚙️ ${esc(t('settings'))}</h3>${langSwitch('')}<div id="s-att">${attHtml()}</div>
  ${dayButtons(date, first)}
  <div class="s-mission">${puppy({ size: 56, peek: true })}<p>${impact ? `<b>${esc(impact)}</b>` : ''}${esc(t(mission === 'cf' ? 'missionCf' : 'missionShop'))}</p></div></div>`

// ---- Help (Dipak 2026-12-17: staff found the screens hard): a picture guide per page, shown once per phone, read aloud on request ----

const GUIDES = {
  route: [['🗺️', 'g_f1'], ['🛍️', 'g_f2'], ['🧭', 'g_f3'], ['📷', 'g_f4'], ['↕️', 'g_run5']],
  runner2: [['🗺️', 'g_run1'], ['🧭', 'g_f3'], ['📷', 'g_f4'], ['↕️', 'g_run5']],
  shopgo2: [['🛵', 'g_go1'], ['🧭', 'g_f3'], ['📷', 'g_f4']],
  kitchen: [['🍳', 'g_kit1'], ['⚖️', 'g_kit2'], ['🛍️', 'g_kit3']],
  cook: [['🔥', 'g_cook1'], ['🍲', 'g_cook2'], ['✅', 'g_cook3']],
}
/** Reads a line out loud in the staff's language (phones that have the voice). Emoji are left out. */
export function say(text) {
  if (!('speechSynthesis' in window)) return
  try {
    speechSynthesis.cancel()
    const u = new SpeechSynthesisUtterance(String(text).replace(/[\u{1F000}-\u{1FAFF}\u2190-\u27BF\uFE0F]/gu, ' '))
    u.lang = LOCALE[lang()]
    const v = speechSynthesis.getVoices().find((x) => x.lang.replace('_', '-').toLowerCase().startsWith(lang()))
    if (v) u.voice = v
    u.rate = 0.9
    speechSynthesis.speak(u)
  } catch {}
}
const sayBtn = (text) => ('speechSynthesis' in window ? `<button type="button" class="s-say" data-say="${esc(text)}" aria-label="${esc(t('listen'))}">🔊</button>` : '')
export function showGuide(kind) {
  const rows = GUIDES[kind]
  if (!rows) return
  let d = $('#s-guide')
  if (!d) {
    d = document.createElement('dialog')
    d.id = 's-guide'
    d.className = 's-ask s-guide'
    document.body.append(d)
  }
  const text = rows.map(([, k], i) => `${i + 1}. ${t(k)}`).join(' ')
  d.innerHTML = `<h2>❓ ${esc(t('howTo'))}</h2><ol class="s-guide-list">${rows.map(([e, k], i) => `<li><i>${i + 1}</i><span aria-hidden="true">${e}</span><p>${esc(t(k))}</p></li>`).join('')}</ol>
    <div class="s-ask-btns">${'speechSynthesis' in window ? `<button type="button" class="plain" data-g="say"><span aria-hidden="true">🔊</span>${esc(t('listen'))}</button>` : ''}<button type="button" class="ok" data-g="ok"><span aria-hidden="true">✓</span>${esc(t('gotIt'))}</button></div>`
  d.querySelector('[data-g="say"]')?.addEventListener('click', () => say(text))
  d.querySelector('[data-g="ok"]').onclick = () => d.close()
  d.addEventListener('close', () => { try { speechSynthesis.cancel() } catch {} }, { once: true })
  d.showModal()
  d.scrollTop = 0 // the browser focuses the button at the bottom, which hid the first steps on short phones
  try { localStorage.setItem(`nnt_help_${kind}`, '1') } catch {}
}
/** The help button, the 🔊 buttons, and the guide by itself the first time this phone opens the page. */
function bindHelp(guide) {
  view().querySelectorAll('[data-help]').forEach((b) => (b.onclick = () => showGuide(b.dataset.help)))
  view().querySelectorAll('[data-say]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); say(b.dataset.say) }))
  if (!guide || isOwner() || isManager() || document.querySelector('dialog[open]')) return
  let seen = true
  try { seen = localStorage.getItem(`nnt_help_${guide}`) === '1' } catch {}
  if (!seen) setTimeout(() => showGuide(guide), 400)
}

/** A closed stop or bag: number, name, one line, tap to open. */
const rowBtn = (attr, n, name, line, right = '›') => `<button type="button" class="s-row" ${attr}><span class="s-no">${n}</span><span class="s-row-main"><b>${esc(name)}</b><small>${line}</small></span><span class="s-row-go">${right}</span></button>`

// ---- Automatic attendance (Dipak): a day counts when the staff member does work in the app. Days only, never money. ----

let att = null
const ATT_WORK = { cook: () => t('cooking'), kitchen: () => t('kitchen'), pack: () => t('packing'), deliver: () => t('deliveries'), photo: () => t('deliveries'), orders: () => t('wkOrders'), office: () => t('wkOffice') }
const attOpen = () => { try { return localStorage.getItem('nnt_att_open') === '1' } catch { return false } }
function attHtml() {
  const a = att?.d
  if (!a?.linked) return ''
  const counted = a.todayCounted
  const dates = Object.keys(a.days)
  const lead = (new Date(`${dates[0]}T00:00:00Z`).getUTCDay() + 6) % 7 // Monday first
  return `<div class="s-att-today ${counted ? 'yes' : 'no'}"><span aria-hidden="true">${counted ? '✅' : '⏳'}</span><div><b>${esc(counted ? t('attToday') : t('attNotYet'))}</b>
      <span>${counted && a.firstAt ? esc(`${t('attFirst', { x: new Date(a.firstAt).toLocaleTimeString(lang() === 'en' ? 'en-IN' : `${lang()}-IN`, { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) })}${ATT_WORK[a.firstKind] ? ` · ${ATT_WORK[a.firstKind]()}` : ''}`) : counted ? '' : esc(t('attHow'))}</span></div></div>
    <details class="s-att-days" ${attOpen() ? 'open' : ''}><summary><b>${esc(t('myDays', { x: monthWord(a.month) }))}</b><span>${esc(t('workedShort', { x: a.worked }))}</span></summary>
      <div class="s-att-grid">${'<i class="pad"></i>'.repeat(lead)}${dates.map((d) => `<i class="${{ work: 'w', half: 'h', off: 'o', absent: 'o', check: 'o', wait: 'f', '': 'f', out: 'x' }[a.days[d]]} ${d === a.today ? 't' : ''}">${Number(d.slice(8))}</i>`).join('')}</div>
      <div class="s-att-count"><div><b>${a.worked}</b>${esc(t('daysWorked'))}</div><div><b>${a.off}</b>${esc(t('daysOff'))}</div><div><b>${a.left}</b>${esc(t('daysLeft'))}</div></div></details>`
}
/** Fills the attendance strip; asks the server again until today is counted, then once a minute. */
async function fillAttendance() {
  if (isOwner()) return // the owner previewing the staff view isn't on the payroll
  const fresh = att && att.d.todayCounted && att.d.today === todayIST() && Date.now() - att.at < 60000
  if (!fresh) {
    try { att = { at: Date.now(), d: await api('/admin/work/me') } } catch { return }
  }
  const box = document.getElementById('s-att')
  if (!box) return
  box.innerHTML = attHtml()
  box.querySelector('details')?.addEventListener('toggle', (e) => { try { localStorage.setItem('nnt_att_open', e.target.open ? '1' : '0') } catch {} })
}
/** Ticks kept on the phone (pots, weighing, bags) also tell the server, so the day counts. */
function markWork(kind) {
  if (isOwner()) return
  api('/admin/work', { method: 'POST', body: { kind } }).then(() => { if (!att?.d?.todayCounted) { att = null; fillAttendance() } }).catch(() => {})
}

/** Two big day buttons instead of a calendar. Another date (owner picked it) shows as a third, selected button. */
function dayButtons(value, first) {
  const d0 = todayIST()
  const days = first === 'tomorrow' ? [[addDays(d0, 1), t('tomorrow')], [d0, t('today')]] : [[d0, t('today')], [addDays(d0, 1), t('tomorrow')]]
  if (!days.some(([d]) => d === value)) days.push([value, dayLabel(value)])
  return `<div class="s-days">${days.map(([d, label]) => `<button type="button" class="${d === value ? 'on' : ''}" data-day="${d}"><b>${esc(label)}</b><span>${esc(dayLabel(d))}</span></button>`).join('')}</div>`
}
function bindCommon(setDate, pdf, guide = '') {
  pupShown = true
  bindHelp(guide)
  view().querySelectorAll('[data-day]').forEach((b) => (b.onclick = () => setDate(b.dataset.day)))
  bindLang()
  bindViewSwitch()
  fillAttendance()
  bindSharePdf('share-pdf', ...pdf)
}

const progress = (done, total, what) => {
  const pct = total ? Math.round((done / total) * 100) : 0
  return `<div class="s-progress ${total && done === total ? 'all' : ''}"><div class="s-progress-text"><b>${done} / ${total}</b><span>${esc(what)}</span>${total && done === total ? `<span class="s-yay">✅ ${esc(t('allDone'))}</span>` : ''}</div>
    <div class="s-bar"><div style="width:${pct}%">${pct > 0 && pct < 100 ? `<i class="s-bar-paw">${pawIcon()}</i>` : ''}</div></div></div>`
}

const step = (n, emoji, title, note = '') => `<div class="s-step"><span class="s-step-no">${n}</span><h2>${emoji} ${esc(title)}</h2>${note ? `<span class="s-step-note">${esc(note)}</span>` : ''}</div>`
const emptyBig = (_emoji, text) => `<div class="s-empty">${puppy({ size: 120 })}<p>${esc(text)}</p></div>`
const foot = () => `<div class="s-foot"><button class="ghost" id="share-pdf">⬇ <span>${esc(t('sharePdf'))}</span></button></div>`

const mapBtn = (url) => (url ? `<a class="s-btn map" href="${esc(url)}" target="_blank" rel="noopener"><span aria-hidden="true">🧭</span>${esc(t('map'))}</a>` : '')
const callBtn = (phone) => (phoneDigits(phone) ? `<a class="s-btn call" href="${telLink(phone)}"><span aria-hidden="true">📞</span>${esc(t('call'))}</a>` : '')
/** A new order not paid yet can't go out (the server refuses it); runners don't collect money, so the office sorts it. */
const unpaidOrder = (kind, status, due) => kind === 'order' && status === 'PENDING' && Number(due) > 0
const notPaidBox = () => `<div class="s-wait">⏳ ${esc(t('notPaid'))}</div>`

/**
 * A big question with picture buttons, instead of a small browser pop-up. Resolves with the chosen value, or null.
 * title is HTML (escape names first). choices: [{ value, emoji, label, tone: 'ok' | 'bad' | 'plain' }]
 */
export function bigAsk({ emoji = '❓', title, text = '', choices }) {
  let d = $('#s-ask')
  if (!d) {
    d = document.createElement('dialog')
    d.id = 's-ask'
    d.className = 's-ask'
    document.body.append(d)
  }
  d.innerHTML = `<div class="s-ask-emoji" aria-hidden="true">${emoji}</div><h2>${title}</h2>${text ? `<p>${esc(text)}</p>` : ''}
    <div class="s-ask-btns">${choices.map((c, i) => `<button type="button" class="${c.tone || 'plain'}" data-i="${i}"><span aria-hidden="true">${c.emoji || ''}</span>${esc(c.label)}</button>`).join('')}</div>`
  d.showModal()
  return new Promise((resolve) => {
    let picked = null
    d.querySelectorAll('[data-i]').forEach((b) => (b.onclick = () => { picked = choices[Number(b.dataset.i)].value; d.close() }))
    d.addEventListener('close', () => resolve(picked), { once: true })
  })
}
const askUndo = (name) => bigAsk({
  emoji: '↩',
  title: t('undoQ', { x: `<b>${esc(name)}</b>` }),
  text: t('onlyIfNot'),
  choices: [{ value: true, label: t('yesUndo'), tone: 'bad' }, { value: null, label: t('goBack') }],
})

/** Saves, then thanks the staff member (the puppy hops in) while the page refreshes. */
async function doSave(fn, title, sub = '', opts = {}) {
  try {
    await fn()
    celebrate(title, sub, opts)
    refresh()
  } catch (err) {
    toast(err.message)
  }
}
/** A local tick: paws pop from the button; finishing the whole set gets the big thank-you. */
function tickFx(btn, wasDone, nowAllDone, title) {
  if (wasDone) return
  pawBurst(btn)
  if (nowAllDone) celebrate(title, t('hero'), { big: true })
}

// ---- Shop kitchen ----

let kStep = ''
/** k: /admin/kitchen. setDate(d) loads another day; pdf: bindSharePdf arguments. */
export function kitchenSimple(k, setDate, pdf) {
  const tk = ticks('kitchen', k.date)
  const nothing = !k.dishes.length && !k.plans.length && !k.packing.length && !k.sized?.length
  const parts = (k.ingredientParts?.length ? k.ingredientParts : k.ingredients?.length ? [{ label: 'Recipe', lines: k.ingredients }] : [])
  const weighLines = [
    ...parts.flatMap((g, gi) => g.lines.filter((l) => !l.makes).map((l, li) => ({ id: `w${gi}.${li}`, group: g.label, name: l.name, amount: gramsText(l.grams, l.unit) }))),
    ...(k.addonIngredients ?? []).map((l, i) => ({ id: `a${i}`, group: t('extras'), name: l.name, amount: gramsText(l.grams) })),
  ]
  const makes = parts.flatMap((g) => g.lines.filter((l) => l.makes))
  const bags = k.packing.map((p, i) => ({ ...p, id: `b${i}`, batch: k.batches?.find((b) => b.customer === p.customer && (b.kind === 'subscription') === (p.kind === 'subscription')) }))
  const packed = bags.filter((b) => tk.has(b.id)).length
  // One step on the screen at a time (Dipak: simpler): 1 what to make, 2 weigh, 3 pack, with a Next button.
  const steps = [
    k.dishes.length || k.plans.length ? ['cook', '🍳', t('kWhat')] : null,
    weighLines.length ? ['weigh', '⚖️', t('weigh')] : null,
    bags.length ? ['pack', '🛍️', t('packBags')] : null,
  ].filter(Boolean)
  const stepDone = (id) => (id === 'cook' ? tk.has('seen-cook') : id === 'weigh' ? weighLines.every((l) => tk.has(l.id)) : bags.every((b) => tk.has(b.id)))
  if (!steps.some(([id]) => id === kStep)) kStep = (steps.find(([id]) => !stepDone(id)) ?? steps[0])?.[0] ?? ''
  const si = steps.findIndex(([id]) => id === kStep)
  const next = steps[si + 1]
  const n = si
  const stepper = steps.length > 1 ? `<div class="s-stepper">${steps.map(([id, e, label], i) => `<button type="button" class="${id === kStep ? 'on' : ''} ${stepDone(id) ? 'full' : ''}" data-kstep="${id}"><i>${stepDone(id) ? '✓' : i + 1}</i><span aria-hidden="true">${e}</span><b>${esc(label)}</b></button>`).join('')}</div>` : ''
  view().innerHTML = `${head('🍲', t('kitchen'), t('kitchenSub'), 'shop', { guide: 'kitchen' })}
    ${dayButtons(k.date, 'tomorrow')}
    ${k.allergies.map((a) => `<div class="s-alert"><span aria-hidden="true">⚠️</span><div><b>${esc(t('noFood', { x: a.allergies.join(', ').toUpperCase() }))}</b><span>${esc(t('forPet', { x: `${a.pet} (${a.owner})` }))}</span></div></div>`).join('')}
    ${nothing ? emptyBig('😴', t('nothingCook')) : `${stepper}
    ${kStep === 'cook' ? `${step(n + 1, '🍳', t('kWhat'))}
      <div class="s-cook">${[...k.dishes.map((d) => [d.quantity, d.name]), ...k.plans.map((p) => [p.deliveries, p.name])].map(([q, name]) => `<div class="s-cook-row"><b>${q}</b><span>×</span><h3>${esc(name)}</h3></div>`).join('')}</div>` : ''}
    ${kStep === 'weigh' ? `${step(n + 1, '⚖️', t('weigh'), t('tapWhenDone'))}
      ${[...new Set(weighLines.map((l) => l.group))].map((g) => `<h3 class="s-sub">${foodName(g)}</h3><div class="s-tiles">${weighLines.filter((l) => l.group === g).map((l) => `
        <button type="button" class="s-tile ${tk.has(l.id) ? 'done' : ''}" data-tick="${l.id}"><span class="s-tile-pic" aria-hidden="true">${tk.has(l.id) ? '✅' : foodEmoji(l.name)}</span><span class="s-tile-name">${foodName(l.name)}</span><b>${esc(l.amount)}</b></button>`).join('')}</div>`).join('')}
      ${makes.length ? `<p class="s-note">${makes.map((m) => `${foodEmoji(m.name)} ${esc(t('makes', { x: gramsText(m.grams, m.unit) }))} ${esc(m.name.toLowerCase().replace(/^makes:?\s*/, ''))}`).join(' · ')}</p>` : ''}` : ''}
    ${kStep === 'pack' ? `${step(n + 1, '🛍️', t('packBags'))}
      ${progress(packed, bags.length, t('bagsPacked'))}
      <div class="s-cards">${bags.map((b, i) => {
        const done = tk.has(b.id)
        const bt = b.batch
        return `<div class="s-card ${done ? 'done' : ''}">
          <div class="s-card-top"><span class="s-no">${done ? '✓' : i + 1}</span><div class="s-card-name"><h3>${esc(b.customer)}</h3>
            ${bt?.dogs?.length ? `<span>🐶 ${esc(bt.dogs.join(', '))}</span>` : ''}</div>
            ${b.kind === 'subscription' ? `<span class="s-tag plan">${esc(t('plan'))}</span>` : bt?.trial ? `<span class="s-tag trial">${esc(t('trial'))}</span>` : ''}</div>
          ${done ? '' : `<ul class="s-items">${b.items.map((it) => `<li>${esc(it)}</li>`).join('')}</ul>
          ${bt ? `<div class="s-big-line"><span>🥣</span><b>${esc(t('meals', { x: bt.meals }))} × ${bt.mealGrams} g</b></div><div class="s-small">${esc(bt.size)} · ${esc(bt.style)}</div>` : ''}
          ${bt?.addons?.length ? `<div class="s-extra">➕ ${bt.addons.map((a) => `<b>${esc(a.name)}</b>${a.total ? ` ${esc(gramsText(a.total))}` : ''}`).join(', ')}</div>` : ''}
          ${b.note ? `<div class="s-memo">📝 ${esc(b.note)}</div>` : ''}
          ${bt?.hasRecipe ? `<details class="s-recipe"><summary>${esc(t('seeRecipe'))}</summary>${(bt.parts?.length ? bt.parts : [{ label: 'Recipe', lines: bt.ingredients }]).map((g) => `<h4>${esc(g.label)}</h4>${g.lines.map((l) => `<div class="s-recipe-row"><span>${foodEmoji(l.name)} ${foodName(l.name)}</span><b>${esc(gramsText(l.total, l.unit))}</b></div>`).join('')}`).join('')}</details>` : ''}`}
          <button type="button" class="s-main ${done ? 'undo' : 'ok'}" data-tick="${b.id}">${done ? `↩ ${esc(t('notPacked'))}` : `✓ ${esc(t('packed'))}`}</button>
        </div>`
      }).join('')}</div>` : ''}
    ${next ? `<button type="button" class="s-main go s-next" data-kstep="${next[0]}">${next[1]} ${esc(t('nextTo', { x: next[2] }))} →</button>` : ''}`}
    ${foot()}`
  bindCommon(setDate, pdf, 'kitchen')
  view().querySelectorAll('[data-kstep]').forEach((b) => (b.onclick = () => {
    if (kStep === 'cook' && !tk.has('seen-cook')) tk.toggle('seen-cook')
    kStep = b.dataset.kstep
    kitchenSimple(k, setDate, pdf)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }))
  view().querySelectorAll('[data-tick]').forEach((b) => (b.onclick = () => {
    const id = b.dataset.tick
    const was = tk.has(id)
    tk.toggle(id)
    if (!was) markWork('kitchen')
    const set = id.startsWith('b') ? bags.map((x) => x.id) : weighLines.map((x) => x.id)
    tickFx(b, was, set.every((x) => tk.has(x)), id.startsWith('b') ? t('cheerAllBags') : t('cheerWeighed'))
    kitchenSimple(k, setDate, pdf)
  }))
}

// ---- Photo proof (Dipak): every stop needs a photo before Delivered, and the next stop opens only after that ----

/** Shrinks a camera picture to a light JPEG, so it uploads fast on mobile data. */
async function shrink(file, max = 1280) {
  const bmp = await createImageBitmap(file)
  const s = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(bmp.width * s), height: Math.round(bmp.height * s) })
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height)
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('photo'))), 'image/jpeg', 0.72))
}
/** Opens the back camera (a computer opens its file picker). Resolves with the photo, or null when cancelled. */
function pickPhoto() {
  return new Promise((resolve) => {
    const inp = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*' })
    inp.setAttribute('capture', 'environment')
    inp.onchange = async () => {
      const f = inp.files?.[0]
      if (!f) return resolve(null)
      try { resolve(await shrink(f)) } catch { resolve(f) }
    }
    inp.click()
  })
}
/** key: "cf|spotId", "order|id" or "subscription|id". then: marks the stop delivered after the photo is saved; cheer: its thank-you. */
async function snapPhoto(key, date, btn, then, cheer) {
  const [kind, ref] = key.split('|')
  const photo = await pickPhoto()
  if (!photo) return
  const form = new FormData()
  form.append('kind', kind)
  form.append('ref', ref)
  form.append('date', date)
  form.append('file', photo, 'photo.jpg')
  if (btn) { btn.disabled = true; btn.innerHTML = `⏳ ${esc(t('photoSaving'))}` }
  try {
    await api('/admin/delivery-photos', { method: 'POST', form })
    if (then) await then()
    pawBurst(btn)
    if (cheer) celebrate(...cheer)
    else popSound()
    refresh()
  } catch (err) {
    toast(err.message)
    refresh()
  }
}
const photoSrc = (photo) => `/admin/delivery-photos/${encodeURIComponent(photo.id)}`
/** The photo's link for the customer (opens without signing in, for 30 days). */
const photoLink = (photo) => `${location.origin}/api/p/${encodeURIComponent(photo.token || '')}`
/** What the customer gets on WhatsApp: when it was delivered and the photo. */
const waText = (photo, cf, name) => {
  const time = new Date(photo.at || Date.now()).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })
  return cf
    ? `🐾 Nom Nom Tails: today's food for the streeties at ${name} was dropped off at ${time}. Photo: ${photoLink(photo)}\nThank you for feeding them! 💛`
    : `🐾 Nom Nom Tails: your furbaby's fresh meal was delivered at ${time}. Photo: ${photoLink(photo)}\nEnjoy! 💛`
}
/** A finished stop: its photo, name and Undo. */
const doneRowPhoto = (name, attrs, photo, phone) => `<div class="s-done-row">${photo ? `<img class="s-thumb" data-auth-src="${esc(photoSrc(photo))}" alt="">` : ''}<span>✅ ${esc(name)}</span>${photo && phoneDigits(phone) ? `<a class="s-undo wa" href="${esc(waLink(phone, waText(photo, false, name)))}" target="_blank" rel="noopener" data-wa="${esc(photo.id)}">💬 ${esc(photo.sentAt ? t('sendAgain') : t('send'))}</a>` : ''}<button type="button" class="s-undo" ${attrs} data-name="${esc(name)}">↩</button></div>`
/** Owner's full views: a small photo of the delivery; tapping it opens it big. */
export const photoThumb = (photo) => (photo ? `<button type="button" class="photo-thumb" data-bigphoto="${esc(photoSrc(photo))}" title="Delivery photo"><img data-auth-src="${esc(photoSrc(photo))}" alt="Delivery photo"></button>` : '')
export function bindPhotoThumbs() {
  loadAuthImages(view())
  view().querySelectorAll('[data-bigphoto]').forEach((b) => (b.onclick = async () => {
    try { window.open(await authImage(b.dataset.bigphoto), '_blank', 'noopener') } catch (err) { toast(err.message) }
  }))
}
function bindPhotos(date) {
  loadAuthImages(view())
  view().querySelectorAll('[data-snap]').forEach((b) => (b.onclick = () => snapPhoto(b.dataset.snap, date, b)))
  // WhatsApp opens with the message ready; the app notes the tap and opens Delivered.
  view().querySelectorAll('[data-wa]').forEach((a) => a.addEventListener('click', () => {
    api(`/admin/delivery-photos/${encodeURIComponent(a.dataset.wa)}/sent`, { method: 'POST' }).then(() => setTimeout(refresh, 600)).catch((err) => toast(err.message))
  }))
}

// ---- Always the live list (Dipak: staff used an old PDF and missed new drops) ----

let liveTimer = null
/** Staff delivery and packing screens reload their list every minute while open, so new or changed stops show up. */
function keepLive() {
  if (liveTimer) return
  const page = location.hash
  liveTimer = setInterval(() => {
    if (location.hash !== page || !simpleOn()) { clearInterval(liveTimer); liveTimer = null; return }
    if (document.visibilityState !== 'visible' || document.querySelector('dialog[open]')) return
    refresh()
  }, 60_000)
}
/** Names of stops that appeared since this phone last looked at the list (not on the first look). */
function newStops(scope, date, items) {
  const key = `nnt_seen_${scope}_${date}`
  let seen = null
  try { seen = JSON.parse(sessionStorage.getItem(key) || 'null') } catch {}
  try { sessionStorage.setItem(key, JSON.stringify(items.map(([k]) => k))) } catch {}
  if (!seen) return []
  return items.filter(([k]) => !seen.includes(k)).map(([, name]) => name)
}
const newBanner = (names) => (names.length ? `<div class="s-new">🆕 <b>${esc(t('newStops', { n: names.length }))}</b><span>${esc(names.join(', '))}</span></div>` : '')
const liveFoot = () => `<p class="s-live">🔄 ${esc(t('liveList'))}</p>`

// ---- Shop deliveries ----

/** The stop open on the shop deliveries screen; the others are one-line rows (Dipak: simpler for staff). */
let shopOpen = ''
/** d: /admin/deliveries. One open stop with numbered steps (Start going, photo, Delivered); tap a row to open another. */
export function deliveriesSimple(d, setDate, pdf) {
  const stops = d.groups.flatMap((g) => g.stops.map((s) => ({ ...s, zone: g.zone })))
  const done = stops.filter((s) => s.status === 'DELIVERED')
  const waiting = stops.filter((s) => s.status !== 'DELIVERED' && unpaidOrder(s.kind, s.status, s.amountDue))
  const left = stops.filter((s) => s.status !== 'DELIVERED' && !waiting.includes(s))
  const keyOf = (s) => `${s.kind}:${s.id}`
  if (!left.some((s) => keyOf(s) === shopOpen)) shopOpen = left[0] ? keyOf(left[0]) : ''
  const card = (s, n) => {
    const phone = s.customer.phone || s.address?.phone
    const started = s.status === 'IN_DELIVERY'
    const key = `${s.kind}|${s.id}`
    const speak = `${t('stopNo', { x: n })}. ${s.customer.name}. ${s.items.map((it) => `${it.quantity} ${it.name}`).join(', ')}. ${started ? t('photoDoneNote') : t('startGoing')}`
    return `<div class="s-card s-card-now ${started ? 'going' : ''}">
      <div class="s-card-top"><span class="s-no">${n}</span><div class="s-card-name"><h3>${esc(s.customer.name)}</h3><span>📍 ${esc(s.area || s.zone)}${s.pincode ? ` · ${esc(s.pincode)}` : ''}</span></div>
        ${s.kind === 'subscription' ? `<span class="s-tag plan">${esc(t('plan'))}</span>` : ''}${sayBtn(speak)}</div>
      <ul class="s-items">${s.items.map((it) => `<li><b>${it.quantity} ×</b> ${esc(it.name)}</li>`).join('')}</ul>
      <div class="s-addr">${s.address ? esc(addressText(s.address)) : `⚠️ ${esc(t('noAddress'))}`}</div>
      ${s.note ? `<div class="s-memo">📝 ${esc(s.note)}</div>` : ''}
      <div class="s-btn-row">${mapBtn(mapsLink(s.address, s.area))}${callBtn(phone)}</div>
      ${!started ? `<button type="button" class="s-main go" data-go="${s.kind}:${esc(s.id)}">🛵 ${esc(t('startGoing'))}</button>`
        : s.photo ? `<button type="button" class="s-main ok" data-done="${s.kind}:${esc(s.id)}">✓ ${esc(t('delivered'))}</button>`
          : `<button type="button" class="s-main ok photo" data-snapdone="${esc(key)}"><span aria-hidden="true">📷</span>${esc(t('photoDone'))}<small>${esc(t('photoDoneNote'))}</small></button>`}
    </div>`
  }
  const list = left.map((s, i) => (keyOf(s) === shopOpen ? card(s, i + 1)
    : rowBtn(`data-open="${esc(keyOf(s))}"`, i + 1, s.customer.name, `📍 ${esc(s.area || s.zone)}${s.status === 'IN_DELIVERY' ? ' · 🛵' : ''}`))).join('')
  view().innerHTML = `${top('🛵', t('deliveries'), 'shopgo2')}
    ${shareCard()}
    ${newBanner(newStops('shop', d.date, stops.map((s) => [`${s.kind}|${s.id}`, s.customer.name])))}
    ${stops.length ? `${progress(done.length, stops.length - waiting.length, t('deliveredCount'))}
      ${left.length > 1 ? `<p class="s-note s-list-note">${esc(t('otherStops'))}</p>` : ''}
      ${left.length ? `<div class="s-stops">${list}</div>` : ''}
      ${waiting.length ? `<h3 class="s-sub">⏳ ${esc(t('waitOffice'))}</h3><div class="s-cards">${waiting.map((s) => `<div class="s-card"><div class="s-card-top"><div class="s-card-name"><h3>${esc(s.customer.name)}</h3><span>📍 ${esc(s.area || s.zone)}</span></div></div>${notPaidBox()}</div>`).join('')}</div>` : ''}
      ${done.length ? `<h3 class="s-sub">✅ ${esc(t('done'))}</h3><div class="s-done-list">${done.map((s) => doneRowPhoto(s.customer.name, `data-undo="${s.kind}:${esc(s.id)}"`, s.photo, s.customer.phone || s.address?.phone)).join('')}</div>` : ''}`
      : emptyBig('😴', t('noDeliveries'))}
    ${liveFoot()}
    ${tail(d.date, 'today', 'shop', stops.length ? t('impactShop', { n: stops.length }) : '')}`
  bindCommon(setDate, pdf, 'shopgo2')
  bindShareCard()
  bindPhotos(d.date)
  keepLive()
  view().querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => { shopOpen = b.dataset.open; deliveriesSimple(d, setDate, pdf); view().querySelector('.s-card-now')?.scrollIntoView({ block: 'start', behavior: 'smooth' }) }))
  const find = (key) => { const [kind, id] = key.split(':'); return { kind, id, s: stops.find((x) => x.id === id && x.kind === kind) } }
  // Orders take a status; meal plan deliveries take a mark for the day (null clears it).
  const send = (kind, id, status) => (kind === 'order'
    ? api(`/admin/orders/${id}`, { method: 'PATCH', body: { status } })
    : api(`/admin/subscription-deliveries/${id}/${d.date}`, { method: 'PUT', body: { status } }))
  view().querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => {
    const { kind, id } = find(b.dataset.go)
    doSave(() => send(kind, id, 'IN_DELIVERY'), t('cheerOnWay'), t('customerTold'))
  }))
  const cheer = (s) => (left.length === 1 ? [t('cheerAllShop', { x: stops.length }), t('hero'), { big: true }] : [t('cheerShopDelivered', { x: s.customer.name })])
  view().querySelectorAll('[data-done]').forEach((b) => (b.onclick = () => {
    const { kind, id, s } = find(b.dataset.done)
    doSave(() => send(kind, id, 'DELIVERED'), ...cheer(s))
  }))
  // One tap: camera, photo saved, stop delivered.
  view().querySelectorAll('[data-snapdone]').forEach((b) => (b.onclick = () => {
    const { kind, id, s } = find(b.dataset.snapdone.replace('|', ':'))
    snapPhoto(b.dataset.snapdone, d.date, b, () => send(kind, id, 'DELIVERED'), cheer(s))
  }))
  view().querySelectorAll('[data-undo]').forEach((b) => (b.onclick = async () => {
    const { kind, id } = find(b.dataset.undo)
    if (!(await askUndo(b.dataset.name))) return
    doSave(() => send(kind, id, kind === 'order' ? 'IN_DELIVERY' : null), t('undone'))
  }))
}

// ---- Community production ----

/** p: /admin/community/production. */
export function productionSimple(p, setDate, pdf) {
  const tk = ticks('cfpots', p.date)
  const shared = Array.from({ length: p.vessels.count }, (_, i) => ({ id: String(i), no: i + 1, title: t('pot', { x: i + 1 }), kg: p.vessels.kgEach, lines: p.vessels.lines }))
  // Basic: a pot of its own, numbered after the shared ones.
  let potNo = shared.length
  const own = p.separate.filter((x) => x.vessel).map((x) => ({ ...x, batches: Array.from({ length: x.count }, (_, i) => ({ id: `${x.id}-${i}`, no: ++potNo, title: `${t('pot', { x: potNo })} · ${x.shortName}`, kg: x.kgEach, lines: x.lines, note: x.note })) }))
  // Veg Bowl: its own small batches, never in the chicken pots.
  const veg = p.separate.filter((x) => !x.vessel).map((x) => ({ ...x, batches: Array.from({ length: x.count }, (_, i) => ({ id: `${x.id}-${i}`, no: i + 1, title: x.count > 1 ? `${x.name} ${i + 1}` : x.name, kg: x.kgEach, lines: x.lines, note: x.note })) }))
  const alone = [...own, ...veg]
  const pots = [...shared, ...alone.flatMap((x) => x.batches)]
  const potCard = (b) => {
    const done = tk.has(b.id)
    return `<div class="s-card pot ${done ? 'done' : ''}"><div class="s-card-top"><span class="s-no">${done ? '✓' : b.no}</span><div class="s-card-name"><h3>${esc(b.title)}</h3><span>${esc(t('kgFood', { x: kgText(b.kg) }))}</span></div></div>
          ${done ? '' : `<div class="s-recipe-list">${b.lines.map((l) => `<div class="s-recipe-row big"><span>${foodEmoji(l.name)} ${foodName(l.name)}</span><b>${esc(qty(l.qty, l.unit))}</b></div>`).join('')}</div>${b.note ? `<p class="s-cook-steps">${esc(b.note)}</p>` : ''}`}
          <button type="button" class="s-main ${done ? 'undo' : 'ok'}" data-pot="${esc(b.id)}">${done ? `↩ ${esc(t('notDone'))}` : `✓ ${esc(t('potDone'))}`}</button></div>`
  }
  const potsDone = pots.filter((b) => tk.has(b.id)).length
  const pieces = p.items?.reduce((n, i) => n + (i.pieces || 0), 0)
  view().innerHTML = `${head('🔥', t('cooking'), t('community'), 'cf', { guide: 'cook' })}
    ${p.total ? `
      <div class="s-hero"><small>${esc(t('toCook'))}</small><b>${kgText(p.total)} <span>kg</span></b>${p.vessels.count ? `<span>${esc(t('potsTimes', { x: p.vessels.count }))} × ${kgText(p.vessels.kgEach)} kg · ${esc(p.vessels.items.join(' + '))}</span>` : ''}${own.map((x) => `<span>${esc(t(x.count > 1 ? 'potsTimes' : 'onePot', { x: x.count }))} × ${kgText(x.kgEach)} kg · ${esc(x.shortName)}</span>`).join('')}</div>
      ${p.lateChanges.length ? `<div class="s-alert"><span aria-hidden="true">⚠️</span><div><b>${esc(t('changedAfterStart'))}</b><span>${p.lateChanges.map((c) => `${esc(c.spot)} ${esc(c.summary)}`).join(' · ')}</span></div></div>` : ''}
      <div class="s-items-big">${p.items.map((i) => `<div><span>${foodEmoji(i.name)}</span><h3>${foodName(i.name)}</h3><b>${kgText(i.kg)} kg</b></div>`).join('')}
        ${pieces ? `<div><span>🍗</span><h3>${esc(t('chickenPieces'))}</h3><b>${kgText(pieces)}</b></div>` : ''}</div>
      ${p.locked
        ? `<div class="s-paid">🔥 ${esc(t('cookingStarted', { x: timeLabel(p.locked.at) }))}${p.locked.by ? ` · ${esc(p.locked.by)}` : ''}</div>`
        : `<button type="button" class="s-main go" id="lock">🔥 ${esc(t('startCooking'))}</button><p class="s-note">${esc(t('startCookingNote'))}</p>`}
      ${progress(potsDone, pots.length, t('potsDone'))}
      ${shared.length ? `${step(1, '🍲', p.vessels.items.join(' + '), t('samePot'))}<div class="s-cards">${shared.map(potCard).join('')}</div>` : ''}
      ${alone.map((x, i) => `${step((shared.length ? 2 : 1) + i, foodEmoji(x.name), x.name, x.vessel ? `${t('ownPot')}. ${t('notMixed')}` : `${t('cookAlone')}. ${t('notWithChicken')}`)}<div class="s-cards">${x.batches.map(potCard).join('')}</div>`).join('')}
      <details class="s-recipe"><summary>${esc(t('wholeDay'))}</summary>${p.dayTotal.map((l) => `<div class="s-recipe-row"><span>${foodEmoji(l.name)} ${foodName(l.name)}</span><b>${esc(qty(l.qty, l.unit))}</b></div>`).join('')}</details>`
      : emptyBig('😴', t('nothingCook'))}
    ${foot()}`
  bindCommon(setDate, pdf, 'cook')
  document.getElementById('lock')?.addEventListener('click', async () => {
    if (!(await bigAsk({ emoji: '🔥', title: esc(t('startNowQ')), choices: [{ value: true, emoji: '🔥', label: t('yesStart'), tone: 'ok' }, { value: null, emoji: '↩', label: t('goBack') }] }))) return
    doSave(() => api('/admin/community/production/lock', { method: 'POST', body: { date: p.date, locked: true } }), t('cheerCookStart'))
  })
  view().querySelectorAll('[data-pot]').forEach((b) => (b.onclick = () => {
    const was = tk.has(b.dataset.pot)
    tk.toggle(b.dataset.pot)
    if (!was) markWork('cook')
    const all = pots.every((b) => tk.has(b.id))
    tickFx(b, was, all, t('cheerAllPots'))
    if (!was && !all) celebrate(t('cheerPot'), '', { ms: 1400 })
    productionSimple(p, setDate, pdf)
  }))
}

// ---- Community packing & runner deliveries ----

const bagsText = (d) => {
  if (!d.packets) return t('loose', { x: kgText(d.kg) })
  const parts = d.packets.parts.map((x) => (x.count === 1 ? t('bagOf', { x: kgText(x.size) }) : t('bagsOf', { n: x.count, x: kgText(x.size) })))
  if (d.packets.loose) parts.push(t('loose', { x: kgText(d.packets.loose) }))
  return parts.join(' + ') || t('loose', { x: kgText(d.kg) })
}

/** The route on screen, the stop open as the big card, and the order being changed, if any. */
let routeSel = ''
let goOpen = ''
let reorder = null
/**
 * p: /admin/community/packing. One screen, one route, two steps (Dipak 2026-12-21: runners found two tabs and many
 * buttons hard): 1 pack every bag (a tap ticks a bag), 2 deliver, which opens by itself once every bag on the route is
 * packed (shared on the server, so a runner who doesn't pack waits for it). At each stop one button takes the photo
 * and marks it delivered; sending the photo on WhatsApp stays optional, on the done list.
 * Runners without packing (p.mine) see only their own stops; packers without the runner job see only step 1.
 */
export function packingSimple(p, setDate, pdf) {
  const canPack = !p.mine
  const canGo = canOpen('cf_delivery') || isOwner() || isManager()
  const all = [...p.drops.map((d) => ({ d, pos: d.dropOrder, shop: false })), ...(p.shop ?? []).map((d) => ({ d, pos: d.pos, shop: true }))]
  const routeKey = (x) => x.d.routeId ?? 'none'
  const routes = [...new Map(all.map((x) => [routeKey(x), x.d.route || t('noRoute')])).entries()]
  const inRoute = (id) => all.filter((x) => routeKey(x) === id).sort((a, b) => a.pos - b.pos || (a.shop ? 1 : -1))
  const isDone = (x) => (x.shop ? x.d.delivered : !!x.d.deliveredAt)
  const keyOf = (x) => (x.shop ? `${x.d.kind}|${x.d.id}` : `cf|${x.d.spotId}`)
  // Packed counts every bag on the route, home orders too, also when this runner carries only some of them.
  const packCount = (id) => {
    if (p.routePack?.[id]) return p.routePack[id]
    const l = inRoute(id)
    return { done: l.filter((x) => x.d.packed).length, total: l.length }
  }
  const routePacked = (id) => { const c = packCount(id); return c.done === c.total }
  if (!routes.some(([id]) => id === routeSel)) {
    routeSel = (routes.find(([id]) => inRoute(id).some((x) => !isDone(x))) ?? routes[0])?.[0] ?? ''
  }

  /** A bag to pack: the whole row is the tick box. */
  const bagRow = (x, n) => {
    const d = x.d
    const on = !!d.packed
    const what = x.shop ? `🏠 ${d.items.map((i) => `${i.quantity} × ${esc(i.name)}`).join(', ')}` : `🛍️ ${esc(bagsText(d))} · ${foodEmoji(d.itemName)} ${foodName(d.itemName || '')}${d.pieces != null ? ` · 🍗 ${esc(t('pieces', { x: kgText(d.pieces) }))}` : ''}`
    const warn = !on && d.repack ? `<em class="s-check-warn">🔁 ${esc(t('repack', { x: kgText(d.repack.kg), y: kgText(d.kg) }))}</em>`
      : !on && d.late?.length ? `<em class="s-check-warn">⚠️ ${esc(t('changed', { x: d.late.join(', ') }))}</em>` : ''
    return `<button type="button" class="s-check ${on ? 'on' : ''}" data-pack="${esc(keyOf(x))}" aria-pressed="${on}">
      <span class="s-box" aria-hidden="true">${on ? '✓' : n}</span>
      <span class="s-row-main"><b>${esc(d.name)}</b><small>${what}</small>${!on && d.packingNote ? `<em class="s-check-note">📦 ${esc(d.packingNote)}</em>` : ''}${warn}</span>
      ${x.shop ? '' : `<b class="s-row-kg">${kgText(d.kg)}<small>kg</small></b>`}</button>`
  }
  const bagList = (list) => `<div class="s-checks">${list.map((x, i) => bagRow(x, i + 1)).join('')}</div>`

  /** The open stop: what to drop, Map and Call, and one button for photo + delivered. */
  const stopCard = (x, n) => {
    const d = x.d
    const what = x.shop ? d.items.map((i) => `${i.quantity} ${i.name}`).join(', ') : bagsText(d)
    const speak = `${t('stopNo', { x: n })}. ${d.name}. ${what}. ${d.notes || ''} ${t('photoDoneNote')}`
    const done = x.shop ? `data-shop="${esc(d.kind)}|${esc(d.id)}"` : `data-tick="${esc(d.spotId)}"`
    const action = x.shop && unpaidOrder(d.kind, d.status, d.amountDue) ? notPaidBox()
      : d.photo
        ? `<div class="s-photo"><img data-auth-src="${esc(photoSrc(d.photo))}" alt=""><div><b>✅ ${esc(t('photoTaken'))}</b></div></div><button type="button" class="s-main ok" ${done} data-name="${esc(d.name)}">✓ ${esc(t('delivered'))}</button>`
        : `<button type="button" class="s-main ok photo" data-snapdone="${esc(keyOf(x))}"><span aria-hidden="true">📷</span>${esc(t('photoDone'))}<small>${esc(t('photoDoneNote'))}</small></button>`
    return `<div class="s-card ${x.shop ? 'shop' : ''} s-card-now">
      <div class="s-card-top"><span class="s-no">${n}</span><div class="s-card-name"><h3>${esc(d.name)}</h3><span>📍 ${esc((x.shop ? d.address : '') || d.area || '')}</span></div>
        ${x.shop ? `<span class="s-tag shop">${esc(t('homeOrder'))}</span>` : `<div class="s-kg"><b>${kgText(d.kg)}</b><small>kg</small></div>`}${sayBtn(speak)}</div>
      ${x.shop ? `<ul class="s-items">${d.items.map((i) => `<li><b>${i.quantity} ×</b> ${esc(i.name)}</li>`).join('')}</ul>` : `<div class="s-big-line"><span>🛍️</span><b>${esc(bagsText(d))}</b></div>`}
      ${d.notes ? `<div class="s-memo">📝 ${esc(d.notes)}</div>` : ''}
      <div class="s-btn-row">${mapBtn(d.mapUrl)}${callBtn(d.phone)}</div>
      ${action}
    </div>`
  }
  const stopRow = (x, n) => rowBtn(`data-gopen="${esc(keyOf(x))}"`, n, x.d.name, x.shop ? `🏠 ${esc(t('homeOrder'))}` : `📍 ${esc(x.d.area || '')} · ${kgText(x.d.kg)} kg`, x.d.photo ? '📷' : '›')
  /** A delivered stop: photo, name, send it on WhatsApp if needed, Undo. */
  const doneRow = (x) => {
    const d = x.d
    const send = d.photo && phoneDigits(d.phone) ? `<a class="s-undo wa" href="${esc(waLink(d.phone, waText(d.photo, !x.shop, d.name)))}" target="_blank" rel="noopener" data-wa="${esc(d.photo.id)}">💬 ${esc(d.photo.sentAt ? t('sendAgain') : t('send'))}</a>` : ''
    return `<div class="s-done-row">${d.photo ? `<img class="s-thumb" data-auth-src="${esc(photoSrc(d.photo))}" alt="">` : ''}<span>✅ ${esc(d.name)}</span>${send}<button type="button" class="s-undo" data-undo="${x.shop ? `shop|${esc(d.kind)}|${esc(d.id)}` : `cf|${esc(d.spotId)}`}" data-name="${esc(d.name)}">↩</button></div>`
  }
  // Runners (and the manager) move stops up and down to the order they ride (Dipak). Saved for the route, so it stays next time.
  const orderKey = (x) => (x.shop ? `${x.d.kind}:${x.d.id}` : x.d.spotId)
  const reorderBlock = (id) => {
    const open = inRoute(id).filter((x) => !isDone(x))
    const byKey = new Map(open.map((x) => [orderKey(x), x]))
    reorder.keys = [...reorder.keys.filter((k) => byKey.has(k)), ...open.map(orderKey).filter((k) => !reorder.keys.includes(k))]
    const last = reorder.keys.length - 1
    return `<p class="s-note s-list-note">↕️ ${esc(t('orderHint'))}</p>
      <div class="s-order">${reorder.keys.map((k, i) => {
        const x = byKey.get(k)
        return `<div class="s-order-row ${reorder.moved === k ? 'moved' : ''}"><span class="s-no">${i + 1}</span><span class="s-row-main"><b>${esc(x.d.name)}</b><small>${x.shop ? `🏠 ${esc(t('homeOrder'))}` : `📍 ${esc(x.d.area || '')} · ${kgText(x.d.kg)} kg`}</small></span>
          <button type="button" class="s-mv" data-mv="${i}" data-dir="-1" ${i === 0 ? 'disabled' : ''} aria-label="${esc(t('up'))}">▲</button><button type="button" class="s-mv" data-mv="${i}" data-dir="1" ${i === last ? 'disabled' : ''} aria-label="${esc(t('down'))}">▼</button></div>`
      }).join('')}</div>
      <div class="s-order-btns"><button type="button" class="s-main ok" data-order-save>✓ ${esc(t('saveOrder'))}</button><button type="button" class="s-main undo" data-order-cancel>${esc(t('cancel'))}</button></div>`
  }
  /** Big step header: number, words, count. state: now | done | locked */
  const bigStep = (n, state, title, count = '') => `<div class="s-bigstep ${state}"><i>${state === 'done' ? '✓' : state === 'locked' ? '🔒' : n}</i><b>${esc(title)}</b>${count ? `<span>${esc(count)}</span>` : ''}</div>`

  const routeBlock = (id) => {
    const list = inRoute(id)
    const open = list.filter((x) => !isDone(x))
    const c = packCount(id)
    const packed = c.done === c.total
    const parts = []
    // Step 1: pack.
    if (!packed) {
      parts.push(bigStep(1, 'now', t('step1Pack'), `${c.done} / ${c.total}`))
      parts.push(canPack ? `<p class="s-note s-list-note">${esc(t('tapBag'))}</p>${bagList(list)}`
        : `<div class="s-wait-pack">${puppy({ size: 90 })}<div><b>📦 ${esc(t('waitPacking', { x: routes.find(([r]) => r === id)?.[1] ?? '' }))}</b><span>${esc(t('waitPackingSub', { x: `${c.done} / ${c.total}` }))}</span>
          <button type="button" class="s-main go" data-recheck>🔄 ${esc(t('checkAgain'))}</button></div></div>`)
      if (canGo) parts.push(bigStep(2, 'locked', t('step2Go'), t('lockedGo')))
      return parts.join('')
    }
    if (canPack) parts.push(`<details class="s-packed-again">${bigStep(1, 'done', t('step1Pack'), `${c.done} / ${c.total}`).replace('<div', '<summary').replace(/<\/div>$/, '</summary>')}${bagList(list)}</details>`)
    if (!canGo) return `${parts.join('')}<div class="s-route-done">✅ ${esc(t('routePackedGo'))}</div>`
    // Step 2: deliver, one big card for the stop to do now, the rest as rows.
    parts.push(bigStep(2, open.length ? 'now' : 'done', t('step2Go'), `${list.length - open.length} / ${list.length}`))
    if (reorder?.id === id) return parts.join('') + reorderBlock(id)
    if (!open.length) parts.push(`<div class="s-route-done">✅ ${esc(t('routeAllDone'))}</div>`)
    else {
      if (!open.some((x) => keyOf(x) === goOpen)) goOpen = keyOf(open[0])
      parts.push(`<div class="s-stops">${open.map((x) => {
        // The trip boundary comes from the full route, so a reload note stays after earlier stops are done.
        const prev = list[list.indexOf(x) - 1]
        const trip = (x.d.trip ?? 1) > 1 && prev && (prev.d.trip ?? 1) !== (x.d.trip ?? 1)
          ? `<div class="s-reload">🔁 ${esc(t('reload'))}</div><div class="s-trip">🛵 ${esc(t('trip', { x: x.d.trip }))}</div>` : ''
        const n = list.indexOf(x) + 1
        return `${trip}${keyOf(x) === goOpen ? stopCard(x, n) : stopRow(x, n)}`
      }).join('')}</div>`)
      if (open.length > 1) parts.push(`<button type="button" class="s-reorder" data-reorder="${esc(id)}">↕️ ${esc(t('changeOrder'))}</button>`)
    }
    const done = list.filter(isDone)
    if (done.length) parts.push(`<h3 class="s-sub">✅ ${esc(t('done'))}</h3><div class="s-done-list">${done.map(doneRow).join('')}</div>`)
    return parts.join('')
  }
  // Route buttons only when there is a choice; each says where it stands.
  const routeTabs = () => (routes.length < 2 ? '' : `<div class="s-route-tabs">${routes.map(([id, name]) => {
    const list = inRoute(id)
    const c = packCount(id)
    const n = list.filter(isDone).length
    const state = n === list.length ? `✅ ${esc(t('allDone'))}` : c.done < c.total ? `📦 ${c.done} / ${c.total} ${esc(t('packedShort'))}` : `🛵 ${n} / ${list.length} ${esc(t('deliveredShort'))}`
    return `<button type="button" class="${id === routeSel ? 'on' : ''} ${n === list.length ? 'full' : ''}" data-route="${esc(id)}"><b>${esc(name)}</b><span>${state}</span></button>`
  }).join('')}</div>`)

  const guide = canPack ? 'route' : 'runner2'
  const title = routes.find(([id]) => id === routeSel)?.[1]
  view().innerHTML = `${top('🛵', routes.length === 1 && title ? title : p.mine ? t('myDeliveries') : t('packDeliver'), guide)}
    ${canGo ? shareCard() : ''}
    ${newBanner(newStops('cf', p.date, all.map((x) => [keyOf(x), x.d.name])))}
    ${all.length ? `${routeTabs()}${routeBlock(routeSel)}` : emptyBig('😴', p.mine ? t('noDeliveriesYou') : t('nothingPack'))}
    ${liveFoot()}
    ${tail(p.date, 'today', 'cf', p.drops.length ? t('impactCf', { kg: kgText(p.drops.reduce((n, d) => n + d.kg, 0)), n: p.drops.length }) : '')}`
  bindCommon(setDate, pdf, guide)
  keepLive()
  if (canGo) bindShareCard()
  bindPhotos(p.date)
  const again = () => packingSimple(p, setDate, pdf)
  const toCard = () => view().querySelector('.s-card-now')?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  view().querySelectorAll('[data-gopen]').forEach((b) => (b.onclick = () => { goOpen = b.dataset.gopen; again(); toCard() }))
  view().querySelectorAll('[data-route]').forEach((b) => (b.onclick = () => { routeSel = b.dataset.route; reorder = null; again() }))
  view().querySelectorAll('[data-recheck]').forEach((b) => (b.onclick = () => refresh()))
  view().querySelectorAll('[data-reorder]').forEach((b) => (b.onclick = () => { reorder = { id: b.dataset.reorder, keys: [], moved: '' }; again(); view().querySelector('.s-order')?.scrollIntoView({ block: 'start', behavior: 'smooth' }) }))
  view().querySelectorAll('[data-mv]').forEach((b) => (b.onclick = () => {
    const i = Number(b.dataset.mv)
    const j = i + Number(b.dataset.dir)
    const k = reorder.keys
    if (j < 0 || j >= k.length) return
    ;[k[i], k[j]] = [k[j], k[i]]
    reorder.moved = k[j]
    popSound()
    again()
  }))
  view().querySelector('[data-order-cancel]')?.addEventListener('click', () => { reorder = null; again() })
  view().querySelector('[data-order-save]')?.addEventListener('click', () => {
    const { id, keys } = reorder
    reorder = null
    doSave(() => api(`/admin/community/routes/${encodeURIComponent(id)}/order`, { method: 'PUT', body: { date: p.date, keys } }), t('orderSaved'))
  })
  // Packed is saved for everyone (the runner's phone waits for it); the screen changes at once and goes back if saving fails.
  view().querySelectorAll('[data-pack]').forEach((b) => (b.onclick = async (e) => {
    e.preventDefault() // inside <details>: a tap ticks the bag, it doesn't fold the list
    const [kind, id] = b.dataset.pack.split('|')
    const x = all.find((y) => keyOf(y) === b.dataset.pack)
    if (!x) return
    const was = !!x.d.packed
    const repack = x.d.repack
    x.d.packed = !was
    x.d.repack = null
    if (p.routePack) delete p.routePack[routeKey(x)]
    if (!was) markWork('pack')
    tickFx(b, was, routePacked(routeKey(x)), t('cheerRoutePacked'))
    again()
    try {
      await api('/admin/community/packed', { method: 'POST', body: { date: p.date, kind, id, packed: !was, ...(x.shop ? {} : { kg: x.d.kg }) } })
    } catch (err) {
      x.d.packed = was
      x.d.repack = repack
      toast(err.message)
      again()
    }
  }))
  const deliver = (x) => (x.shop
    ? x.d.kind === 'order'
      ? api(`/admin/orders/${x.d.id}`, { method: 'PATCH', body: { status: 'DELIVERED' } })
      : api(`/admin/subscription-deliveries/${x.d.id}/${p.date}`, { method: 'PUT', body: { status: 'DELIVERED' } })
    : api(`/admin/community/deliveries/${x.d.spotId}/${p.date}`, { method: 'POST', body: { delivered: true } }))
  const cheer = (x) => {
    const last = all.filter((y) => !isDone(y)).length === 1
    return last ? [t(p.drops.length ? 'cheerAllCf' : 'cheerAllShop', { x: p.drops.length || all.length }), t('hero'), { big: true }]
      : [x.shop ? t('cheerShopDelivered', { x: x.d.name }) : t('cheerCfDelivered', { x: x.d.name })]
  }
  // One tap: camera, then the photo is saved and the stop marked delivered (the photo is the proof, so no "are you sure").
  view().querySelectorAll('[data-snapdone]').forEach((b) => (b.onclick = () => {
    const x = all.find((y) => keyOf(y) === b.dataset.snapdone)
    snapPhoto(b.dataset.snapdone, p.date, b, () => deliver(x), cheer(x))
  }))
  view().querySelectorAll('[data-tick], [data-shop]').forEach((b) => (b.onclick = () => {
    const x = all.find((y) => (b.dataset.tick ? !y.shop && y.d.spotId === b.dataset.tick : y.shop && `${y.d.kind}|${y.d.id}` === b.dataset.shop))
    if (x) doSave(() => deliver(x), ...cheer(x))
  }))
  view().querySelectorAll('[data-undo]').forEach((b) => (b.onclick = async () => {
    if (!(await askUndo(b.dataset.name))) return
    const [type, a, c] = b.dataset.undo.split('|')
    doSave(() => (type === 'cf'
      ? api(`/admin/community/deliveries/${a}/${p.date}`, { method: 'POST', body: { delivered: false } })
      : a === 'order'
        ? api(`/admin/orders/${c}`, { method: 'PATCH', body: { status: 'IN_DELIVERY' } })
        : api(`/admin/subscription-deliveries/${c}/${p.date}`, { method: 'PUT', body: { status: null } })), t('undone'))
  }))
}
