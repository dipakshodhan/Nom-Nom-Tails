import { chimeSound, popSound, tadaSound } from './sound.js'

// Brand flourishes shared with the customer website: the Nom Nom Tails puppy (same drawing as src/components/Puppy.tsx)
// and paw-print bursts (same idea as src/lib/pawFx.ts). Pure DOM + CSS (.pup, .paw-fx in admin.css); skipped for
// people who prefer reduced motion, and they never block taps.

/** The puppy mascot as an SVG string. peek: just the head and paws; excited: fast wag and hop. */
export function puppy({ size = 96, peek = false, excited = false, cls = '' } = {}) {
  const h = peek ? (size * 80) / 120 : (size * 124) / 120
  return `<svg viewBox="${peek ? '0 14 120 80' : '0 0 120 124'}" width="${size}" height="${Math.round(h)}" class="pup ${excited ? 'pup-excited' : ''} ${cls}" overflow="visible" aria-hidden="true">
    ${peek
      ? `<path class="pup-tail pup-tail-peek" d="M93 95 C 102 90, 110 80, 108 64" fill="none" stroke="#f69a50" stroke-width="8" stroke-linecap="round"/>
         <ellipse cx="42" cy="90" rx="10" ry="6" fill="#f69a50"/><ellipse cx="78" cy="90" rx="10" ry="6" fill="#f69a50"/>`
      : `<path class="pup-tail" d="M82 96 C 98 94, 106 82, 103 66" fill="none" stroke="#f69a50" stroke-width="9" stroke-linecap="round"/>
         <ellipse cx="60" cy="98" rx="27" ry="21" fill="#f69a50"/><ellipse cx="60" cy="101" rx="13" ry="14" fill="#fff6ee"/>
         <ellipse cx="48" cy="117" rx="9" ry="5.5" fill="#f69a50"/><ellipse cx="72" cy="117" rx="9" ry="5.5" fill="#f69a50"/>
         <path d="M45 117.5h1.5M50 117.5h1.5M69 117.5h1.5M74 117.5h1.5" stroke="#b3560f" stroke-width="1.4" stroke-linecap="round"/>
         <path d="M40 79 Q60 88 80 79" fill="none" stroke="#3b2a22" stroke-width="5" stroke-linecap="round"/>
         <circle cx="60" cy="87" r="4.2" fill="#fddcc2" stroke="#3b2a22" stroke-width="1.5"/>`}
    <g class="pup-head">
      <ellipse class="pup-ear-l" cx="34" cy="50" rx="10.5" ry="19" fill="#b3560f" transform="rotate(18 34 36)"/>
      <ellipse class="pup-ear-r" cx="86" cy="50" rx="10.5" ry="19" fill="#b3560f" transform="rotate(-18 86 36)"/>
      <circle cx="60" cy="52" r="28" fill="#f69a50"/><ellipse cx="72" cy="44" rx="10" ry="9" fill="#f48229"/>
      <circle cx="41" cy="61" r="4.5" fill="#f27a5c" opacity="0.35"/><circle cx="79" cy="61" r="4.5" fill="#f27a5c" opacity="0.35"/>
      <ellipse cx="60" cy="63" rx="15" ry="11" fill="#fff6ee"/>
      <g class="pup-eyes"><circle cx="49" cy="47" r="3.8" fill="#3b2a22"/><circle cx="71" cy="47" r="3.8" fill="#3b2a22"/>
        <circle cx="50.3" cy="45.7" r="1.2" fill="#fff"/><circle cx="72.3" cy="45.7" r="1.2" fill="#fff"/></g>
      <ellipse cx="60" cy="57" rx="5" ry="3.6" fill="#3b2a22"/>
      <path d="M60 60.5 V63 M53.5 63 Q57 67 60 63 Q63 67 66.5 63" fill="none" stroke="#3b2a22" stroke-width="1.6" stroke-linecap="round"/>
      <path class="pup-tongue" d="M57 65.5 Q60 75 63 65.5 Z" fill="#f2788a"/>
    </g></svg>`
}

const PAW = '<svg viewBox="0 0 64 64" aria-hidden="true"><g fill="currentColor"><ellipse cx="32" cy="42" rx="14" ry="12"/><ellipse cx="13" cy="26" rx="6.5" ry="8.5"/><ellipse cx="24.5" cy="13" rx="6.5" ry="8.5"/><ellipse cx="39.5" cy="13" rx="6.5" ry="8.5"/><ellipse cx="51" cy="26" rx="6.5" ry="8.5"/></g></svg>'
export const pawIcon = () => PAW
export const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

function paw(cls, vars) {
  const el = document.createElement('span')
  el.className = `paw-fx ${cls}`
  el.innerHTML = PAW
  for (const [k, v] of Object.entries(vars)) el.style.setProperty(k, v)
  el.addEventListener('animationend', () => el.remove(), { once: true })
  setTimeout(() => el.remove(), 4000)
  return el
}

/** Paw prints pop out of a button and float away. */
export function pawBurst(from) {
  popSound()
  if (calm() || !from?.getBoundingClientRect) return
  const r = from.getBoundingClientRect()
  if (!r.width) return
  const x = r.left + r.width / 2
  const y = r.top + r.height / 2
  for (let i = 0; i < 7; i++) {
    const a = (-90 + (i - 3) * 26 + (Math.random() * 12 - 6)) * (Math.PI / 180)
    const d = 44 + Math.random() * 30
    document.body.append(paw('paw-burst', { left: `${x}px`, top: `${y}px`, '--dx': `${Math.cos(a) * d}px`, '--dy': `${Math.sin(a) * d}px`, '--r': `${Math.random() * 60 - 30}deg`, '--s': `${0.8 + Math.random() * 0.5}`, 'animation-delay': `${i * 25}ms` }))
  }
}

/** A shower of paw prints in brand colours, for big moments. */
export function pawConfetti(count = 30) {
  if (calm()) return
  const colours = ['#f48229', '#3b2a22', '#f9b783', '#b3560f', '#fddcc2']
  for (let i = 0; i < count; i++) {
    const el = paw('paw-confetti', { left: `${Math.random() * 100}vw`, '--drift': `${Math.random() * 120 - 60}px`, '--spin': `${Math.random() * 540 - 270}deg`, '--size': `${16 + Math.random() * 16}px`, 'animation-duration': `${1.6 + Math.random() * 1.2}s`, 'animation-delay': `${Math.random() * 0.5}s` })
    el.style.color = colours[i % colours.length]
    document.body.append(el)
  }
}

/**
 * A thank-you moment: the puppy hops in with a message, then fades. big: whole screen with confetti (a route or
 * the day is finished); otherwise a card that rises from the bottom and leaves the page usable.
 */
export function celebrate(title, sub = '', { big = false, ms } = {}) {
  document.querySelectorAll('.cheer').forEach((x) => x.remove())
  const el = document.createElement('div')
  el.className = `cheer ${big ? 'big' : ''}`
  el.setAttribute('role', 'status')
  el.innerHTML = `<div class="cheer-card">${puppy({ size: big ? 150 : 74, excited: true })}<div><b></b>${sub ? '<span></span>' : ''}</div></div>`
  el.querySelector('b').textContent = title
  if (sub) el.querySelector('span').textContent = sub
  document.body.append(el)
  big ? tadaSound() : chimeSound()
  if (big) pawConfetti()
  const stay = ms ?? (big ? 3200 : 1900)
  const close = () => { el.classList.add('out'); setTimeout(() => el.remove(), 350) }
  setTimeout(close, stay)
  el.addEventListener('click', close)
}
