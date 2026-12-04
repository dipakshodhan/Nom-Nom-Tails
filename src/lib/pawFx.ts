/**
 * Small pet-themed flourishes: a burst of paw prints when something goes in the cart, and a short
 * trail of paw steps when moving between screens. Pure DOM + CSS (see .paw-fx in index.css), so they
 * cost nothing while idle, never block taps, and are skipped for people who prefer reduced motion.
 */

const PAW_SVG =
  '<svg viewBox="0 0 64 64" aria-hidden="true"><g fill="currentColor"><ellipse cx="32" cy="42" rx="14" ry="12"/><ellipse cx="13" cy="26" rx="6.5" ry="8.5"/><ellipse cx="24.5" cy="13" rx="6.5" ry="8.5"/><ellipse cx="39.5" cy="13" rx="6.5" ry="8.5"/><ellipse cx="51" cy="26" rx="6.5" ry="8.5"/></g></svg>'

const calm = () => typeof window === 'undefined' || (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false)

function paw(className: string, style: Record<string, string>) {
  const el = document.createElement('span')
  el.className = `paw-fx ${className}`
  el.innerHTML = PAW_SVG
  for (const [k, v] of Object.entries(style)) el.style.setProperty(k, v)
  el.addEventListener('animationend', () => el.remove(), { once: true })
  return el
}

/** Paw prints pop out of a button (or a point) and float away. */
export function pawBurst(from: Element | null | { x: number; y: number }) {
  if (calm() || !from) return
  let x: number
  let y: number
  if ('getBoundingClientRect' in from) {
    const r = from.getBoundingClientRect()
    if (!r.width) return
    x = r.left + r.width / 2
    y = r.top + r.height / 2
  } else {
    ;({ x, y } = from)
  }
  const count = 6
  for (let i = 0; i < count; i++) {
    const angle = (-90 + (i - (count - 1) / 2) * 28 + (Math.random() * 12 - 6)) * (Math.PI / 180)
    const dist = 38 + Math.random() * 26
    document.body.appendChild(
      paw('paw-burst', {
        left: `${x}px`,
        top: `${y}px`,
        '--dx': `${Math.cos(angle) * dist}px`,
        '--dy': `${Math.sin(angle) * dist}px`,
        '--r': `${Math.random() * 60 - 30}deg`,
        '--s': `${0.75 + Math.random() * 0.45}`,
        'animation-delay': `${i * 25}ms`,
      }),
    )
  }
}

/** A few paw steps patter across the bottom of the screen: left to right going in, right to left coming back. */
export function pawTrail(direction: 'forward' | 'back') {
  if (calm()) return
  const steps = 5
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1)
    const pos = direction === 'forward' ? 12 + t * 76 : 88 - t * 76
    document.body.appendChild(
      paw('paw-step', {
        left: `${pos}%`,
        '--lift': i % 2 ? '-10px' : '0px',
        '--turn': direction === 'forward' ? '90deg' : '-90deg',
        'animation-delay': `${80 + i * 70}ms`,
      }),
    )
  }
}

/** A shower of paw prints in brand colours, for big moments like placing an order. */
export function pawConfetti(count = 28) {
  if (calm()) return
  const colours = ['#f48229', '#3b2a22', '#f9b783', '#b3560f', '#fddcc2']
  for (let i = 0; i < count; i++) {
    const el = paw('paw-confetti', {
      left: `${Math.random() * 100}vw`,
      '--drift': `${Math.random() * 120 - 60}px`,
      '--spin': `${Math.random() * 540 - 270}deg`,
      '--size': `${14 + Math.random() * 14}px`,
      'animation-duration': `${1.6 + Math.random() * 1.2}s`,
      'animation-delay': `${Math.random() * 0.5}s`,
    })
    el.style.color = colours[i % colours.length]
    document.body.appendChild(el)
  }
}
