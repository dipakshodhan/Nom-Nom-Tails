/**
 * Google Maps links for the delivery run (same rules as the admin app's mapsLink and routeLink):
 * pinned GPS when the customer shared it, else the typed address. "dir" links open turn-by-turn
 * navigation in the Google Maps app on a phone.
 */
interface Place { lat?: number | null; lng?: number | null; line1?: string; line2?: string; city?: string; pin?: string }

const placeOf = (a: Place) => (a.lat != null && a.lng != null ? `${a.lat},${a.lng}` : [a.line1, a.line2, a.city, a.pin].filter(Boolean).join(', '))

/** Navigate to one stop. */
export function navUrl(a: Place | null | undefined) {
  const place = a ? placeOf(a) : ''
  return place ? `https://www.google.com/maps/dir/?${new URLSearchParams({ api: '1', destination: place, travelmode: 'driving' })}` : ''
}

/** One route through several stops in order (Google allows up to 9 waypoints plus the destination). */
export function routeUrl(addresses: (Place | null | undefined)[]) {
  const places = addresses.filter((a): a is Place => !!a).map(placeOf).filter(Boolean).slice(0, 10)
  if (!places.length) return ''
  const destination = places.pop()!
  const p = new URLSearchParams({ api: '1', destination, travelmode: 'driving' })
  if (places.length) p.set('waypoints', places.join('|'))
  return `https://www.google.com/maps/dir/?${p}`
}
