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

export function formatSearchResult(r: NominatimResult) {
  const a = r.address
  const title = a.neighbourhood ?? a.suburb ?? a.village ?? a.town ?? a.city ?? r.display_name.split(',')[0]
  const rest: string[] = []
  if (a.city ?? a.county) rest.push((a.city ?? a.county) as string)
  if (a.state) rest.push(a.state)
  return { title, subtitle: rest.join(', ') }
}
