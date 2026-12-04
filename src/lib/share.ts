/** Sharing links to the website on WhatsApp, Facebook, X, Telegram and email. */

export interface ShareTarget {
  /** Full link to share. */
  url: string
  /** Short title (used by the phone's share sheet and email subject). */
  title: string
  /** A line of text to go with the link. */
  text: string
}

const hashRouter = import.meta.env.VITE_HASH_ROUTER === 'true'

/** The site's own address (https://nomnomtails.in), or VITE_SITE_URL when a build sets it. */
export const SITE_URL: string = (import.meta.env.VITE_SITE_URL || (typeof window !== 'undefined' ? window.location.origin : 'https://nomnomtails.in')).replace(/\/+$/, '')

/** Full link to a page of the site, e.g. pageUrl('/dish/easybase'). */
export function pageUrl(path = '/') {
  const p = path.startsWith('/') ? path : `/${path}`
  return `${SITE_URL}${hashRouter && p !== '/' ? `/#${p}` : p}`
}

const enc = encodeURIComponent

export const SHARE_CHANNELS = [
  { id: 'whatsapp', label: 'WhatsApp', href: (s: ShareTarget) => `https://wa.me/?text=${enc(`${s.text}\n${s.url}`)}` },
  { id: 'facebook', label: 'Facebook', href: (s: ShareTarget) => `https://www.facebook.com/sharer/sharer.php?u=${enc(s.url)}` },
  { id: 'x', label: 'X', href: (s: ShareTarget) => `https://x.com/intent/post?text=${enc(s.text)}&url=${enc(s.url)}` },
  { id: 'telegram', label: 'Telegram', href: (s: ShareTarget) => `https://t.me/share/url?url=${enc(s.url)}&text=${enc(s.text)}` },
  { id: 'email', label: 'Email', href: (s: ShareTarget) => `mailto:?subject=${enc(s.title)}&body=${enc(`${s.text}\n\n${s.url}`)}` },
] as const

export type ShareChannel = (typeof SHARE_CHANNELS)[number]['id']

/** Whether the phone's own share sheet (Web Share API) can share this link. */
export function canShareNatively(s?: ShareTarget) {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false
  try {
    return !s || typeof navigator.canShare !== 'function' || navigator.canShare({ url: s.url, title: s.title, text: s.text })
  } catch {
    return false
  }
}

/** Phones and tablets: open the system share sheet first, it lists every app the person has. */
export function prefersNativeShare() {
  return canShareNatively() && typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches
}

/** Opens the system share sheet. Resolves 'shared', 'cancelled' or 'failed' (then show our own options). */
export async function shareNatively(s: ShareTarget): Promise<'shared' | 'cancelled' | 'failed'> {
  try {
    await navigator.share({ title: s.title, text: s.text, url: s.url })
    return 'shared'
  } catch (err) {
    return (err as DOMException)?.name === 'AbortError' ? 'cancelled' : 'failed'
  }
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // Older browsers and pages without clipboard permission.
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    let ok = false
    try {
      ok = document.execCommand('copy')
    } catch {
      ok = false
    }
    area.remove()
    return ok
  }
}

export const WEBSITE_SHARE: Omit<ShareTarget, 'url'> = {
  title: 'Nom Nom Tails',
  text: 'Fresh, home-cooked meals for furbabies, delivered across North Bengaluru 🐾 5% of every order helps feed community dogs.',
}
