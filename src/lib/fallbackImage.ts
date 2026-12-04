/**
 * Shown when a dish photo is missing or fails to load: a brand peach tile with an orange paw.
 * Inline, so it never depends on another website being reachable.
 */
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><rect width="400" height="300" fill="#fddcc2"/><g fill="#f48229" transform="translate(200 150)"><ellipse cx="0" cy="22" rx="34" ry="28"/><ellipse cx="-40" cy="-14" rx="13" ry="17"/><ellipse cx="-15" cy="-38" rx="13" ry="17"/><ellipse cx="15" cy="-38" rx="13" ry="17"/><ellipse cx="40" cy="-14" rx="13" ry="17"/></g></svg>`

export const FALLBACK_IMG = `data:image/svg+xml,${encodeURIComponent(svg)}`

/** onError handler for <img>: swap to the fallback once (never loops if that fails too). */
export function showFallbackImage(e: { currentTarget: HTMLImageElement }) {
  const img = e.currentTarget
  if (img.dataset.fallback) return
  img.dataset.fallback = '1'
  img.src = FALLBACK_IMG
}
