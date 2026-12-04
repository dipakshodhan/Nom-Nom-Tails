import PincodeChecker from '../components/PincodeChecker'
import { GiCookingPot, GiPawHeart, GiPawPrint } from 'react-icons/gi'
import BrandLogo from '../components/BrandLogo'
import Puppy from '../components/Puppy'
import CommunityStory from '../components/CommunityStory'
import type React from 'react'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { FiBell, FiChevronDown, FiMapPin, FiSearch, FiX, FiTruck } from 'react-icons/fi'
import LocationSheet from '../components/LocationSheet'
import ProductCard from '../components/ProductCard'
import { MealPlanBanner, OrderBanner } from '../components/HomeBanners'
import SponsorBanner from '../components/SponsorBanner'
import { ProductCardSkeleton } from '../components/Skeletons'
import { useAuth } from '../context/AuthContext'
import { useUserLocation } from '../hooks/useUserLocation'
import ReorderCard from '../components/ReorderCard'
import ShareButton from '../components/ShareButton'
import { pageUrl, WEBSITE_SHARE } from '../lib/share'
import { lastReorderable } from '../hooks/useReorder'
import { NotificationsApi, OrdersApi, ProductsApi } from '../lib/api'
import type { Order, Product } from '../types'

const notificationsApi = new NotificationsApi()
const productsApi = new ProductsApi()
const ordersApi = new OrdersApi()

const PROMISES = [
  { icon: <GiCookingPot size={22} />, text: 'Home made meals cooked fresh daily' },
  { icon: <FiTruck size={20} />, text: 'Delivered to your door step' },
  { icon: <GiPawHeart size={22} />, text: '5% of every order helps feed community dogs' },
]

/** The menu from the last visit to Home, so coming back shows it at once (and Back lands where you were). */
let menuCache: Product[] | null = null

const WHATSAPP_ORDER_URL =
  'https://wa.me/919916869595?text=Hello!%20I%20would%20like%20to%20order%20community%20dog%20food'

export default function Home() {
  const navigate = useNavigate()
  const { user, token } = useAuth()
  const [products, setProducts] = useState<Product[]>(menuCache ?? [])
  const [loading, setLoading] = useState(menuCache === null)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [sheetOpen, setSheetOpen] = useState(false)
  const [unread, setUnread] = useState(0)
  const [lastOrder, setLastOrder] = useState<Order | undefined>()
  const { status, location, requestLocation, setManualLocation } = useUserLocation(token)

  useEffect(() => {
    productsApi
      .list()
      .then((list) => {
        menuCache = list.filter((p) => p.isActive)
        setProducts(menuCache)
        setError('')
      })
      .catch(() => {
        if (menuCache === null) setError('Failed to load products. Please try again.')
      })
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    if (token) notificationsApi.getUnreadCount(token).then(setUnread).catch(() => {})
  }, [token])

  useEffect(() => {
    if (!token) return setLastOrder(undefined)
    ordersApi
      .listMine(token)
      .then((list) => setLastOrder(lastReorderable(list)))
      .catch(() => {})
  }, [token])

  const q = search.toLowerCase()
  const filtered = products.filter(
    (p) => p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q),
  )
  const locationLabel =
    status === 'loading' ? 'Detecting...' : status === 'granted' && location ? location.address : 'Enable location'

  return (
    <>
      <div className="max-w-lg md:max-w-3xl lg:max-w-6xl mx-auto px-4 md:px-6">
        <div className="pt-5 pb-4 md:pt-10 md:pb-6">
          {/* Phones have no top bar, so the logo leads the page (min 40px tall per the brand guide) */}
          <BrandLogo className="md:hidden h-10 w-auto mb-4" />
          <div className="flex items-start justify-between gap-3">
          <button onClick={() => setSheetOpen(true)} className="flex items-center gap-1 text-left group mb-1 min-w-0">
            <FiMapPin size={13} className="text-orange-700 shrink-0" />
            <span className="text-sm font-semibold text-gray-800 truncate max-w-[200px] leading-tight">{locationLabel}</span>
            <FiChevronDown size={13} className="text-gray-400 shrink-0" />
          </button>
          <ShareButton variant="pill" label="Share" className="shrink-0 !px-3 !py-1 text-xs" share={{ ...WEBSITE_SHARE, url: pageUrl('/') }} />
          </div>
          {status === 'granted' && location && (
            <p className="text-xs text-gray-400 mb-0.5 truncate max-w-[240px]">Delivering to this location</p>
          )}
          <div className="flex items-center justify-between mt-1">
            <h1 className="text-2xl md:text-4xl font-extrabold text-gray-900 tracking-tight">
              {user ? (
                `Hey ${user.name.split(' ')[0]} 👋`
              ) : (
                <>
                  Fresh dog food for your furbaby{' '}
                  <GiPawPrint className="inline-block align-[-0.1em] text-orange-700 animate-wiggle" aria-hidden />
                </>
              )}
            </h1>
            {user && (
              <button
                onClick={() => navigate('/notifications')}
                className="relative p-2 rounded-full hover:bg-gray-100 transition-colors"
              >
                <FiBell size={22} className="text-gray-700" />
                {unread > 0 && (
                  <span className="absolute top-1 right-1 w-4 h-4 bg-orange-500 text-cocoa text-[10px] font-bold rounded-full flex items-center justify-center leading-none">
                    {unread > 9 ? '9+' : unread}
                  </span>
                )}
              </button>
            )}
          </div>
          <div className="flex items-end justify-between gap-2">
          <p className="text-gray-500 text-sm md:text-base mt-0.5 md:mt-1">
            <span className="font-display font-bold text-orange-700">Full bowls. Wagging tails.</span>{' '}
            What would your furry friend like today?
          </p>
          {/* Our puppy peeks up over the cards below. */}
          <div className="shrink-0 -mb-4 md:-mb-6 relative z-10 overflow-hidden pt-1">
            <Puppy peek size={64} className="pup-peek-in md:w-[84px] md:h-auto" />
          </div>
          </div>
        </div>

        {lastOrder && <ReorderCard order={lastOrder} />}

        {/* On phones the sponsor banner leads, so it shows without scrolling; on wider screens it sits under the two cards. */}
        <div className="flex flex-col gap-3 md:gap-5 mb-4 md:mb-6">
          <div className="grid grid-cols-2 gap-3 md:gap-5">
            <OrderBanner href={WHATSAPP_ORDER_URL} index={0} />
            <MealPlanBanner onClick={() => navigate('/premium')} index={1} />
          </div>
          <SponsorBanner className="order-first md:order-none" />
        </div>

        {/* Our three promises: one compact strip, brand icons, same on every screen. */}
        <ul className="stagger grid grid-cols-3 divide-x divide-orange-100 bg-white rounded-3xl ring-1 ring-orange-100 shadow-sm mb-5 md:mb-8 py-3 md:py-4" style={{ '--i': 3 } as React.CSSProperties}>
          {PROMISES.map((p) => (
            <li key={p.text} className="group flex flex-col md:flex-row items-center md:items-center text-center md:text-left gap-2 md:gap-3 px-2 md:px-5">
              <span
                aria-hidden="true"
                className="shrink-0 w-10 h-10 md:w-12 md:h-12 rounded-2xl bg-gradient-to-br from-orange-400 to-orange-500 text-white flex items-center justify-center shadow-md shadow-orange-200 transition-transform duration-500 ease-[var(--ease-spring)] group-hover:-rotate-6 group-hover:scale-105"
              >
                {p.icon}
              </span>
              <span className="text-[11px] md:text-sm font-bold leading-tight text-cocoa">{p.text}</span>
            </li>
          ))}
        </ul>

        <CommunityStory className="reveal mb-5 md:mb-8" />

        <PincodeChecker title="Do we deliver to you?" compact className="reveal mb-5 md:mb-8 md:max-w-xl">
          <Link to="/delivery-areas" className="inline-block mt-2 text-xs font-semibold text-orange-700 hover:underline">
            See our Bengaluru delivery map
          </Link>
        </PincodeChecker>

        <div className="relative mb-5 md:mb-8 md:max-w-xl">
          <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
          <input
            type="text"
            placeholder="Search products..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-10 py-3 md:py-3.5 bg-white rounded-2xl border border-gray-100 shadow-sm text-sm md:text-base outline-none focus:border-orange-300 focus:ring-4 focus:ring-orange-100 transition-all"
          />
          {search && (
            <button
              onClick={() => setSearch('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 flex items-center justify-center animate-pop"
              aria-label="Clear search"
            >
              <FiX size={14} />
            </button>
          )}
        </div>

        {loading ? (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 md:gap-5">
            {Array.from({ length: 4 }).map((_, i) => (
              <ProductCardSkeleton key={i} />
            ))}
          </div>
        ) : error ? (
          <div className="text-center py-16">
            <p className="text-4xl mb-3">🐾</p>
            <p className="text-gray-500">{error}</p>
            <button onClick={() => window.location.reload()} className="mt-4 text-orange-700 font-medium">
              Retry
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-16">
            <p className="text-4xl mb-3">🐶</p>
            <p className="text-gray-500">{search ? `No products found for "${search}"` : 'No products available yet.'}</p>
          </div>
        ) : (
          <>
            <div className="flex items-baseline justify-between mb-3">
              <h2 className="font-display text-xl md:text-2xl font-extrabold text-cocoa">Our menu</h2>
              <p className="text-xs md:text-sm text-gray-400">
                {filtered.length} {filtered.length === 1 ? 'dish' : 'dishes'}
              </p>
            </div>
            {/* A lone dish gets a wide card instead of half a row of empty space. */}
            <div
              className={
                filtered.length === 1
                  ? 'grid grid-cols-1 max-w-3xl'
                  : 'grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 md:gap-5'
              }
            >
              {filtered.map((p, i) => (
                <div key={p.id} className="stagger flex" style={{ '--i': i } as React.CSSProperties}>
                  <ProductCard product={p} featured={filtered.length === 1} />
                </div>
              ))}
            </div>
          </>
        )}
      </div>
      <LocationSheet
        isOpen={sheetOpen}
        onClose={() => setSheetOpen(false)}
        gpsStatus={status}
        onUseGps={requestLocation}
        onSelectLocation={setManualLocation}
      />
    </>
  )
}
