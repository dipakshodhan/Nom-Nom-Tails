import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FiArrowLeft, FiChevronDown, FiLoader } from 'react-icons/fi'
import PincodeChecker from '../components/PincodeChecker'
import { ServiceabilityApi } from '../lib/api'
import type { ServiceableArea } from '../types'

const CoverageMap = lazy(() => import('../components/CoverageMap'))
const api = new ServiceabilityApi()

/** Flat, distinguishable zone colours; zones beyond these reuse them in order. */
const ZONE_COLORS = ['#f48229', '#2f7d5b', '#3b6ea8', '#8a4fa3', '#b3560f', '#c2417a']

export default function DeliveryAreas() {
  const navigate = useNavigate()
  const [areas, setAreas] = useState<ServiceableArea[] | null>(null)
  const [error, setError] = useState('')
  const [focus, setFocus] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let alive = true
    api.areas().then(
      (a) => alive && setAreas(a),
      () => alive && setError("We couldn't load our delivery areas right now."),
    )
    return () => {
      alive = false
    }
  }, [attempt])

  const zones = useMemo(() => {
    const byZone = new Map<string, ServiceableArea[]>()
    for (const a of areas ?? []) byZone.set(a.zone, [...(byZone.get(a.zone) ?? []), a])
    return [...byZone.entries()]
  }, [areas])

  const zoneColor = useCallback(
    (zone: string) => {
      const i = zones.findIndex(([z]) => z === zone)
      return ZONE_COLORS[(i < 0 ? 0 : i) % ZONE_COLORS.length]
    },
    [zones],
  )

  return (
    <div className="max-w-lg md:max-w-6xl mx-auto px-4 md:px-6 pb-10">
      <div className="pt-6 pb-4 flex items-center gap-3">
        <button onClick={() => navigate(-1)} className="p-2 rounded-full hover:bg-gray-100 transition-colors" aria-label="Back">
          <FiArrowLeft size={20} className="text-gray-700" />
        </button>
        <div>
          <h1 className="text-xl md:text-2xl font-bold font-display text-gray-900 leading-tight">Delivery areas</h1>
          <p className="text-xs md:text-sm text-gray-500">Where we deliver fresh meals across Bengaluru</p>
        </div>
      </div>

      <PincodeChecker title="Do we deliver to you?" hint="Enter your pincode to check before you shop." className="mb-5" />

      {error ? (
        <div className="bg-white rounded-2xl border border-gray-100 p-6 text-center text-sm text-gray-600">
          {error}{' '}
          <button
            onClick={() => {
              setError('')
              setAttempt((n) => n + 1)
            }}
            className="font-semibold text-orange-700 underline"
          >
            Try again
          </button>
        </div>
      ) : areas === null ? (
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-gray-400">
          <FiLoader className="animate-spin" size={16} /> Loading delivery areas…
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_360px] md:items-start">
          <div className="md:sticky md:top-20">
            <Suspense fallback={<div className="w-full h-[320px] sm:h-[420px] md:h-[480px] rounded-2xl bg-gray-100 animate-pulse" />}>
              <CoverageMap areas={areas} zoneColor={zoneColor} focus={focus} />
            </Suspense>
            <div className="flex flex-wrap gap-x-4 gap-y-1.5 mt-3">
              {zones.map(([zone]) => (
                <span key={zone} className="inline-flex items-center gap-1.5 text-xs text-gray-600">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ background: zoneColor(zone) }} /> {zone}
                </span>
              ))}
            </div>
          </div>

          <div>
            <p className="text-xs font-label font-semibold uppercase tracking-wider text-gray-500 mb-2">
              {areas.length} pincodes · {zones.length} zones
            </p>
            <div className="bg-white rounded-2xl border border-gray-100 divide-y divide-gray-100 overflow-hidden">
              {zones.map(([zone, list], zi) => (
                <details key={zone} open={zi === 0} className="group">
                  <summary className="flex items-center gap-3 px-4 py-3.5 cursor-pointer list-none select-none [&::-webkit-details-marker]:hidden hover:bg-gray-50">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: zoneColor(zone) }} />
                    <span className="flex-1 text-sm font-bold text-gray-800">{zone}</span>
                    <span className="text-xs text-gray-400">{list.length}</span>
                    <FiChevronDown size={16} className="text-gray-400 transition-transform group-open:rotate-180" />
                  </summary>
                  <ul className="pb-2">
                    {list.map((a) => (
                      <li key={a.pincode}>
                        <button
                          onClick={() => setFocus(a.pincode)}
                          className={`w-full text-left px-4 py-2.5 hover:bg-orange-50 transition-colors ${focus === a.pincode ? 'bg-orange-50' : ''}`}
                        >
                          <span className="text-sm font-bold text-gray-800 tabular-nums">{a.pincode}</span>
                          <span className="text-sm text-gray-700"> · {a.areaName}</span>
                          {a.localities.length > 0 && <span className="block text-xs text-gray-500 mt-0.5 leading-relaxed">{a.localities.join(', ')}</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                </details>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
