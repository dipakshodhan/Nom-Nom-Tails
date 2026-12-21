import { GiBowlOfRice } from 'react-icons/gi'
import { useEffect, useRef, useState } from 'react'
import { OrdersApi } from '../lib/api'
import type { CommunityMealOffer } from '../types'

const ordersApi = new OrdersApi()

// One shared fetch of /api/community-meal for every ticker and banner on screen, refreshed at most once a minute.
let cache: { at: number; offer: Promise<CommunityMealOffer | null> } | null = null
function loadOffer(): Promise<CommunityMealOffer | null> {
  if (!cache || Date.now() - cache.at > 60_000) {
    cache = { at: Date.now(), offer: ordersApi.communityMeal().catch(() => null) }
  }
  return cache.offer
}

/** The community meal offer (price, on/off) with the site-wide meal counts; null while loading or offline. */
export function useCommunityMeal() {
  const [offer, setOffer] = useState<CommunityMealOffer | null>(null)
  useEffect(() => {
    let live = true
    loadOffer().then((o) => live && setOffer(o))
    return () => {
      live = false
    }
  }, [])
  return offer
}

/** A number that counts up from 0 once it scrolls into view. */
export function CountUp({ value, duration = 1400 }: { value: number; duration?: number }) {
  const [shown, setShown] = useState(0)
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el || value <= 0) {
      setShown(value)
      return
    }
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setShown(value)
      return
    }
    let raf = 0
    const run = () => {
      const start = performance.now()
      const tick = (now: number) => {
        const t = Math.min(1, (now - start) / duration)
        setShown(Math.round(value * (1 - Math.pow(1 - t, 3))))
        if (t < 1) raf = requestAnimationFrame(tick)
      }
      raf = requestAnimationFrame(tick)
    }
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          io.disconnect()
          run()
        }
      },
      { threshold: 0.3 },
    )
    io.observe(el)
    return () => {
      io.disconnect()
      cancelAnimationFrame(raf)
    }
  }, [value, duration])
  return (
    <span ref={ref} className="tabular-nums">
      {shown.toLocaleString('en-IN')}
    </span>
  )
}

type Variant = 'light' | 'dark' | 'inline'

/**
 * "N community dog meals served": every streetie meal so far, from sponsorships, the checkout add-on and
 * the kindness meter (5% of paid orders and plans, in ₹15 meals). Hidden until there is a count.
 */
export default function MealsTicker({ variant = 'light', className = '' }: { variant?: Variant; className?: string }) {
  const offer = useCommunityMeal()
  const served = offer?.mealsServed ?? 0
  if (!served) return null

  if (variant === 'inline') {
    return (
      <p className={`inline-flex items-center gap-1.5 text-xs text-gray-600 ${className}`}>
        <LiveDot />
        <span>
          <b className="text-gray-900">
            <CountUp value={served} />
          </b>{' '}
          streetie meals served so far
        </span>
      </p>
    )
  }

  const dark = variant === 'dark'
  return (
    <div
      className={`flex items-center gap-3 rounded-2xl px-3.5 py-2.5 ${
        dark ? 'bg-white/10 ring-1 ring-white/15 text-white' : 'bg-white ring-1 ring-orange-100 shadow-sm text-gray-900'
      } ${className}`}
      role="status"
      aria-label={`${served.toLocaleString('en-IN')} community dog meals served so far`}
    >
      <span
        className={`w-9 h-9 shrink-0 rounded-xl flex items-center justify-center text-lg ${dark ? 'bg-orange-500' : 'bg-orange-50'}`}
        aria-hidden
      >
        <GiBowlOfRice size={20} className={dark ? 'text-cocoa' : 'text-orange-700'} />
      </span>
      <div className="min-w-0 flex-1 leading-tight">
        <p className="font-display text-xl font-extrabold text-orange-500">
          <CountUp value={served} />
        </p>
        <p className={`text-[11px] font-semibold ${dark ? 'text-white/75' : 'text-gray-500'}`}>
          streetie meals served so far
        </p>
      </div>
      <span className={`flex items-center gap-1 text-[11px] font-extrabold ${dark ? 'text-white/70' : 'text-green-600'}`}>
        <LiveDot /> Live
      </span>
    </div>
  )
}

function LiveDot() {
  return (
    <span className="relative flex w-2 h-2 shrink-0" aria-hidden>
      <span className="absolute inset-0 rounded-full bg-green-500 animate-ping opacity-70" />
      <span className="relative w-2 h-2 rounded-full bg-green-500" />
    </span>
  )
}
