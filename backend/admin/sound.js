// Small happy sounds for staff, made in the browser (no sound files to download): a soft pop for a tick,
// a chime for a delivery, a little tune when a whole job is finished. Each phone can switch them off.
const KEY = 'nnt_staff_sound'
export const soundOn = () => { try { return localStorage.getItem(KEY) !== 'off' } catch { return true } }
export const setSound = (on) => { try { localStorage.setItem(KEY, on ? 'on' : 'off') } catch {} }

let ctx = null
function audio() {
  if (!soundOn()) return null
  try {
    ctx ||= new (window.AudioContext || window.webkitAudioContext)()
    if (ctx.state === 'suspended') ctx.resume()
    return ctx
  } catch { return null }
}

/** One soft note: frequency (Hz), start offset and length (s), wave shape and loudness. */
function note(c, freq, at, len, { type = 'sine', vol = 0.18, slideTo } = {}) {
  const t0 = c.currentTime + at
  const o = c.createOscillator()
  const g = c.createGain()
  o.type = type
  o.frequency.setValueAtTime(freq, t0)
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + len)
  g.gain.setValueAtTime(0.0001, t0)
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + len)
  o.connect(g).connect(c.destination)
  o.start(t0)
  o.stop(t0 + len + 0.02)
}

/** A bubbly pop, for ticking a bag, a pot or an ingredient. */
export function popSound() {
  const c = audio()
  if (!c) return
  note(c, 520, 0, 0.12, { slideTo: 980, vol: 0.16 })
}
/** A bright two-note chime, for a delivery. */
export function chimeSound() {
  const c = audio()
  if (!c) return
  note(c, 784, 0, 0.22, { type: 'triangle', vol: 0.2 })
  note(c, 1175, 0.11, 0.34, { type: 'triangle', vol: 0.2 })
}
/** A short happy tune and a playful "arf", for finishing a route, the bags or the pots. */
export function tadaSound() {
  const c = audio()
  if (!c) return
  ;[523, 659, 784, 1047].forEach((f, i) => note(c, f, i * 0.1, 0.28, { type: 'triangle', vol: 0.2 }))
  note(c, 1047, 0.4, 0.5, { type: 'sine', vol: 0.14 })
  note(c, 420, 0.75, 0.09, { type: 'square', vol: 0.06, slideTo: 300 })
  note(c, 460, 0.88, 0.1, { type: 'square', vol: 0.06, slideTo: 320 })
}
