import { useEffect, useRef, useState } from 'react'
import { FiLoader, FiMapPin, FiNavigation, FiSearch, FiX } from 'react-icons/fi'
import { formatSearchResult, type NominatimResult } from '../lib/geocode'
import type { LocationStatus } from '../hooks/useUserLocation'

interface Props {
  isOpen: boolean
  onClose: () => void
  gpsStatus: LocationStatus
  onUseGps: () => void
  onSelectLocation: (lat: number, lng: number, label: string) => void
}

export default function LocationSheet({ isOpen, onClose, gpsStatus, onUseGps, onSelectLocation }: Props) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<NominatimResult[]>([])
  const [searching, setSearching] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 300)
    } else {
      setQuery('')
      setResults([])
    }
  }, [isOpen])

  useEffect(() => {
    if (debounce.current) clearTimeout(debounce.current)
    if (query.trim().length < 3) {
      setResults([])
      return
    }
    debounce.current = setTimeout(async () => {
      setSearching(true)
      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(query)}&limit=6&addressdetails=1`,
          { headers: { 'Accept-Language': 'en' } },
        )
        setResults(await res.json())
      } catch {
        setResults([])
      } finally {
        setSearching(false)
      }
    }, 400)
  }, [query])

  const select = (r: NominatimResult) => {
    const { title, subtitle } = formatSearchResult(r)
    const label = subtitle ? `${title}, ${subtitle}` : title
    onSelectLocation(parseFloat(r.lat), parseFloat(r.lon), label)
    onClose()
  }

  if (!isOpen) return null

  return (
    <>
      <div className="fixed inset-0 bg-black/40 z-40 backdrop-blur-[2px] animate-fade-in" onClick={onClose} />
      <div
        className="fixed bottom-0 left-0 right-0 z-50 bg-white rounded-t-3xl shadow-2xl max-w-lg mx-auto flex flex-col animate-sheet-up md:bottom-auto md:top-1/2 md:-translate-y-1/2 md:rounded-3xl md:animate-pop"
        style={{ maxHeight: '92dvh' }}
      >
        <div className="flex justify-center pt-3 pb-1">
          <div className="w-10 h-1 rounded-full bg-gray-200" />
        </div>
        <div className="flex items-center justify-between px-5 py-3">
          <h2 className="text-lg font-bold text-gray-900">Select location</h2>
          <button onClick={onClose} className="w-8 h-8 flex items-center justify-center rounded-full bg-gray-100 text-gray-500">
            <FiX size={16} />
          </button>
        </div>
        <div className="px-5 pb-3">
          <div className="relative">
            <FiSearch size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
            {searching && (
              <FiLoader size={14} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-orange-400 animate-spin" />
            )}
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search for area, street name..."
              className="w-full pl-9 pr-9 py-3 bg-gray-50 border border-gray-200 rounded-2xl text-sm outline-none focus:border-orange-400 focus:bg-white transition-colors"
            />
          </div>
        </div>
        <div className="px-5 pb-3">
          <button
            onClick={() => {
              onUseGps()
              onClose()
            }}
            disabled={gpsStatus === 'loading'}
            className="w-full flex items-center gap-3 px-4 py-3.5 rounded-2xl border border-orange-200 bg-orange-50 text-orange-700 font-medium text-sm transition-colors active:bg-orange-100 disabled:opacity-60"
          >
            {gpsStatus === 'loading' ? (
              <FiLoader size={18} className="animate-spin shrink-0" />
            ) : (
              <FiNavigation size={18} className="shrink-0" />
            )}
            <div className="text-left">
              <p className="font-semibold text-orange-700">Use current location</p>
              <p className="text-xs text-orange-400 font-normal">Using GPS</p>
            </div>
          </button>
        </div>
        {results.length === 0 && query.length < 3 && (
          <div className="flex items-center gap-3 px-5 pb-3">
            <div className="flex-1 h-px bg-gray-100" />
            <span className="text-xs text-gray-400">or search for location</span>
            <div className="flex-1 h-px bg-gray-100" />
          </div>
        )}
        <div className="flex-1 overflow-y-auto px-5 pb-8">
          {results.length > 0 ? (
            <ul className="space-y-1">
              {results.map((r) => {
                const { title, subtitle } = formatSearchResult(r)
                return (
                  <li key={r.place_id} className="stagger">
                    <button
                      onClick={() => select(r)}
                      className="w-full flex items-start gap-3 px-3 py-3.5 rounded-2xl text-left hover:bg-gray-50 active:bg-gray-100 transition-colors"
                    >
                      <div className="mt-0.5 w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center shrink-0">
                        <FiMapPin size={14} className="text-gray-500" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-gray-800 truncate">{title}</p>
                        {subtitle && <p className="text-xs text-gray-400 truncate mt-0.5">{subtitle}</p>}
                      </div>
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : query.length >= 3 && !searching ? (
            <div className="text-center py-10">
              <FiMapPin size={28} className="mx-auto mb-2 text-orange-700" aria-hidden />
              <p className="text-sm text-gray-400">No locations found for "{query}"</p>
            </div>
          ) : null}
        </div>
      </div>
    </>
  )
}
