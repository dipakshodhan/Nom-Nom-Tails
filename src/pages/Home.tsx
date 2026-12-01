import { GiPawPrint } from 'react-icons/gi'
import BrandLogo from '../components/BrandLogo'
import type React from 'react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FiBell, FiChevronDown, FiMapPin, FiSearch } from 'react-icons/fi'
import LocationSheet from '../components/LocationSheet'
import ProductCard from '../components/ProductCard'
import FadeImage from '../components/FadeImage'
import { ProductCardSkeleton } from '../components/Skeletons'
import { useAuth } from '../context/AuthContext'
import { useUserLocation } from '../hooks/useUserLocation'
import { NotificationsApi, ProductsApi } from '../lib/api'
import type { Product } from '../types'

const notificationsApi = new NotificationsApi()
const productsApi = new ProductsApi()

const PROMISES = [
  { emoji: '🍳', text: 'Cooked fresh every morning' },
  { emoji: '🚚', text: 'Delivered to your door' },
  { emoji: '🐕', text: '5% of every order to stray rescue' },
  { emoji: '💳', text: 'Pay on delivery, cash or UPI' },
]

const WHATSAPP_ORDER_URL =
  'https://wa.me/919916869595?text=Hello!%20I%20would%20like%20to%20order%20community%20dog%20food'

export default function Home() {
  const navigate = useNavigate()
  const { user, token } = useAuth()
  const [products, setProducts] = useState<Product[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [sheetOpen, setSheetOpen] = useState(false)
  const [unread, setUnread] = useState(0)
  const { status, location, requestLocation, setManualLocation } = useUserLocation(token)

  useEffect(() => {
    productsApi
      .list()
      .then((list) => setProducts(list.filter((p) => p.isActive)))
      .catch(() => setError('Failed to load products. Please try again.'))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    if (token) notificationsApi.getUnreadCount(token).then(setUnread).catch(() => {})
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
                  Fresh meals for your pet{' '}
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
          <p className="text-gray-500 text-sm md:text-base mt-0.5 md:mt-1">
            <span className="font-display font-bold text-orange-700">Full bowls. Wagging tails.</span>{' '}
            What would your furry friend like today?
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 md:gap-5 mb-4 md:mb-6">
          <a
            href={WHATSAPP_ORDER_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="stagger lift group block rounded-2xl md:rounded-3xl overflow-hidden active:opacity-80 transition-opacity shadow-sm"
            style={{ '--i': 0 } as React.CSSProperties}
          >
            <FadeImage
              loading="eager"
              src={`${import.meta.env.BASE_URL}heroaa.jpg`}
              width={1505}
              height={549}
              alt="Order on WhatsApp"
              className="w-full h-auto aspect-[2.6/1] object-cover bg-orange-50 group-hover:scale-[1.03]"
            />
          </a>
          <button
            onClick={() => navigate('/premium')}
            className="stagger lift group block rounded-2xl md:rounded-3xl overflow-hidden active:opacity-80 transition-opacity w-full p-0 border-0 bg-transparent cursor-pointer shadow-sm"
            style={{ '--i': 1 } as React.CSSProperties}
          >
            <FadeImage
              loading="eager"
              src={`${import.meta.env.BASE_URL}herob.jpg`}
              width={1436}
              height={567}
              alt="Order meal plans"
              className="w-full h-auto aspect-[2.6/1] object-cover bg-orange-50 group-hover:scale-[1.03]"
            />
          </button>
        </div>

        <div className="flex gap-2 md:gap-3 overflow-x-auto scrollbar-hide -mx-4 px-4 md:mx-0 md:px-0 mb-5 md:mb-8">
          {PROMISES.map((p, i) => (
            <div
              key={p.text}
              className="stagger shrink-0 flex items-center gap-2 bg-white border border-orange-100 rounded-full pl-2 pr-3.5 py-1.5 md:py-2 shadow-sm"
              style={{ '--i': i + 2 } as React.CSSProperties}
            >
              <span className="w-7 h-7 rounded-full bg-orange-50 flex items-center justify-center text-sm">{p.emoji}</span>
              <span className="text-xs md:text-sm font-semibold text-gray-700 whitespace-nowrap">{p.text}</span>
            </div>
          ))}
        </div>

        <div className="relative mb-5 md:mb-8 md:max-w-xl">
          <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
          <input
            type="text"
            placeholder="Search products..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-3 md:py-3.5 bg-white rounded-2xl border border-gray-100 shadow-sm text-sm md:text-base outline-none focus:border-orange-300 focus:ring-4 focus:ring-orange-100 transition-all"
          />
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
            <p className="text-xs md:text-sm text-gray-400 mb-3">{filtered.length} items available</p>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 md:gap-5">
              {filtered.map((p, i) => (
                <div key={p.id} className="stagger flex" style={{ '--i': i } as React.CSSProperties}>
                  <ProductCard product={p} />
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
