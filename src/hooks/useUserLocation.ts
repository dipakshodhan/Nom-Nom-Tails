import { useCallback, useEffect, useState } from 'react'
import { AddressesApi } from '../lib/api'
import { reverseGeocode } from '../lib/geocode'
import type { SavedLocation } from '../types'

const LOCATION_KEY = 'nom_nom_location'
const addressesApi = new AddressesApi()

export type LocationStatus = 'idle' | 'loading' | 'granted' | 'denied' | 'unavailable'

function loadLocation(): SavedLocation | null {
  try {
    const raw = localStorage.getItem(LOCATION_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}
function saveLocation(loc: SavedLocation) {
  localStorage.setItem(LOCATION_KEY, JSON.stringify(loc))
}

export function useUserLocation(token: string | null) {
  const [status, setStatus] = useState<LocationStatus>(() => (loadLocation() ? 'granted' : 'idle'))
  const [location, setLocation] = useState<SavedLocation | null>(() => loadLocation())
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!token || location) return
    addressesApi
      .getCurrentLocation(token)
      .then((cur) => {
        if (cur && cur.lat && cur.lng) {
          const loc = { lat: cur.lat, lng: cur.lng, address: cur.displayName }
          setLocation(loc)
          setStatus('granted')
          saveLocation(loc)
        }
      })
      .catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])

  const apply = useCallback(
    (loc: SavedLocation) => {
      setLocation(loc)
      setStatus('granted')
      saveLocation(loc)
      if (token) addressesApi.upsertCurrentLocation(token, loc.lat, loc.lng, loc.address).catch(() => {})
    },
    [token],
  )

  const requestLocation = useCallback(async () => {
    if (!('geolocation' in navigator)) {
      setStatus('unavailable')
      return
    }
    setStatus('loading')
    setError(null)
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude } = pos.coords
        try {
          apply({ lat: latitude, lng: longitude, address: await reverseGeocode(latitude, longitude) })
        } catch {
          apply({ lat: latitude, lng: longitude, address: `${latitude.toFixed(4)}, ${longitude.toFixed(4)}` })
        }
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setStatus('denied')
          setError('Location access denied.')
        } else {
          setStatus('unavailable')
          setError('Unable to fetch location.')
        }
      },
      { enableHighAccuracy: true, timeout: 10000 },
    )
  }, [apply])

  const setManualLocation = useCallback(
    (lat: number, lng: number, address: string) => apply({ lat, lng, address }),
    [apply],
  )

  return { status, location, error, requestLocation, setManualLocation }
}
