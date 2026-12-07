import { useState } from 'react'
import { FiCheckCircle, FiLoader, FiNavigation } from 'react-icons/fi'
import type { Address } from '../types'

interface Props {
  address: Address
  /** Saves the pin on the address (lat/lng only). */
  onPin: (id: string, lat: number, lng: number) => Promise<unknown>
  compact?: boolean
}

/** True when the address carries a GPS pin our rider can navigate to. */
export const hasPin = (a?: Pick<Address, 'lat' | 'lng'> | null) => a?.lat != null && a?.lng != null

/**
 * Asks the customer to pin the exact spot of a saved address that has no GPS location, so the
 * delivery rider's Navigate button goes straight to the door. Only meant to be tapped at that address.
 */
export default function PinLocation({ address, onPin, compact }: Props) {
  const [state, setState] = useState<'idle' | 'locating' | 'done' | 'error'>('idle')
  const [error, setError] = useState('')

  if (hasPin(address) || state === 'done') {
    return state === 'done' ? (
      <p className="flex items-center gap-1.5 text-xs font-semibold text-green-700">
        <FiCheckCircle size={13} /> Location pinned. Our rider will find you easily.
      </p>
    ) : null
  }

  const pin = () => {
    if (!('geolocation' in navigator)) {
      setState('error')
      setError("This phone can't share its location.")
      return
    }
    setState('locating')
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          await onPin(address.id, pos.coords.latitude, pos.coords.longitude)
          setState('done')
        } catch (err) {
          setState('error')
          setError(err instanceof Error ? err.message : 'Could not save your location.')
        }
      },
      (err) => {
        setState('error')
        setError(err.code === err.PERMISSION_DENIED ? 'Location is blocked. Allow it in your browser settings and try again.' : 'Could not get your location. Try again.')
      },
      { enableHighAccuracy: true, timeout: 10000 },
    )
  }

  return (
    <div className={`rounded-xl border border-orange-200 bg-orange-50 ${compact ? 'p-3' : 'p-3.5'}`}>
      <p className="text-xs font-bold text-gray-800">Help our rider find your door</p>
      <p className="mt-0.5 text-xs text-gray-600">If you're at this address now, pin your exact location so we can navigate straight to you.</p>
      <button
        type="button"
        onClick={pin}
        disabled={state === 'locating'}
        className="mt-2 inline-flex items-center gap-2 rounded-lg bg-orange-500 px-3 py-2 text-xs font-bold text-cocoa disabled:opacity-60"
      >
        {state === 'locating' ? <FiLoader size={13} className="animate-spin" /> : <FiNavigation size={13} />}
        {state === 'locating' ? 'Getting location…' : "I'm here: pin my location"}
      </button>
      {state === 'error' && <p className="mt-1.5 text-xs text-red-600">{error}</p>}
    </div>
  )
}
