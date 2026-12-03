export interface NominatimResult {
  place_id: number
  lat: string
  lon: string
  display_name: string
  address: Record<string, string | undefined>
}

/** Turns coordinates into a short "Neighbourhood, City" label. */
export async function reverseGeocode(lat: number, lng: number): Promise<string> {
  const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`, {
    headers: { 'Accept-Language': 'en' },
  })
  if (!res.ok) return `${lat.toFixed(4)}, ${lng.toFixed(4)}`
  const data = await res.json()
  const a = data.address ?? {}
  const parts: string[] = []
  if (a.neighbourhood || a.suburb || a.village || a.town) parts.push(a.neighbourhood ?? a.suburb ?? a.village ?? a.town)
  if (a.city || a.county || a.state_district) parts.push(a.city ?? a.county ?? a.state_district)
  return parts.length > 0 ? parts.join(', ') : (data.display_name ?? `${lat.toFixed(4)}, ${lng.toFixed(4)}`)
}

export interface GeoAddress {
  /** House / building / street, e.g. "12, 4th Cross Road". */
  line1: string
  /** Area / neighbourhood, used as the landmark line. */
  line2: string
  city: string
  state: string
  pin: string
}

const PIN_RE = /^[1-9]\d{5}$/
const firstPin = (value: unknown) => {
  const m = String(value ?? '').match(/[1-9]\d{5}/)
  return m && PIN_RE.test(m[0]) ? m[0] : ''
}

/** OpenStreetMap (Nominatim) reverse lookup at street level. */
async function nominatimReverse(lat: number, lng: number): Promise<{ address: Record<string, string | undefined>; display_name?: string } | null> {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`,
      { headers: { 'Accept-Language': 'en' } },
    )
    if (!res.ok) return null
    const data = await res.json()
    return data && data.address ? data : null
  } catch {
    return null
  }
}

/**
 * BigDataCloud's free browser-side reverse geocoder. OpenStreetMap often has no
 * postcode for Indian streets, so this fills in the PIN code and state.
 */
async function bigDataCloudReverse(lat: number, lng: number): Promise<{ postcode?: string; city?: string; locality?: string; principalSubdivision?: string } | null> {
  try {
    const res = await fetch(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}&localityLanguage=en`,
    )
    if (!res.ok) return null
    return await res.json()
  } catch {
    return null
  }
}

/**
 * Turns coordinates into address-form fields: street, area, city, state and PIN.
 * Asks two free providers at once and merges them, so the PIN code is filled
 * even where OpenStreetMap doesn't know it.
 */
export async function reverseGeocodeAddress(lat: number, lng: number): Promise<GeoAddress> {
  const [osm, bdc] = await Promise.all([nominatimReverse(lat, lng), bigDataCloudReverse(lat, lng)])
  const a = osm?.address ?? {}
  const uniq = (xs: (string | undefined)[]) => {
    const seen = new Set<string>()
    return xs.filter((x): x is string => {
      const v = x?.trim()
      if (!v || seen.has(v.toLowerCase())) return false
      seen.add(v.toLowerCase())
      return true
    })
  }

  const city = a.city ?? a.town ?? a.municipality ?? a.village ?? a.county ?? a.state_district ?? bdc?.city ?? bdc?.locality ?? ''
  const areas = uniq([a.neighbourhood, a.residential, a.quarter, a.suburb, a.city_district, a.hamlet]).filter(
    (x) => x.toLowerCase() !== city.toLowerCase(),
  )
  const place = a.building ?? a.amenity ?? a.shop ?? a.office ?? a.house_name
  const street = uniq([a.house_number, place, a.road ?? a.pedestrian ?? a.footway])
  const usedInLine1 = new Set(street.map((x) => x.toLowerCase()))

  let line1 = street.join(', ')
  let restAreas = areas
  if (!line1) {
    // No street name known: use the most specific area as line 1.
    line1 = areas[0] ?? ''
    restAreas = areas.slice(1)
  }
  const line2 = restAreas.filter((x) => !usedInLine1.has(x.toLowerCase())).slice(0, 2).join(', ')

  return {
    line1,
    line2,
    city,
    state: a.state ?? bdc?.principalSubdivision ?? '',
    pin: firstPin(a.postcode) || firstPin(bdc?.postcode),
  }
}

export function formatSearchResult(r: NominatimResult) {
  const a = r.address
  const title = a.neighbourhood ?? a.suburb ?? a.village ?? a.town ?? a.city ?? r.display_name.split(',')[0]
  const rest: string[] = []
  if (a.city ?? a.county) rest.push((a.city ?? a.county) as string)
  if (a.state) rest.push(a.state)
  return { title, subtitle: rest.join(', ') }
}
