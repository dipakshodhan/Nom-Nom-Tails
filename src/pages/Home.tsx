import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FiBell, FiChevronDown, FiMapPin, FiSearch } from 'react-icons/fi'
import LocationSheet from '../components/LocationSheet'
import ProductCard from '../components/ProductCard'
import Spinner from '../components/Spinner'
import { useAuth } from '../context/AuthContext'
import { useUserLocation } from '../hooks/useUserLocation'
import { NotificationsApi, ProductsApi } from '../lib/api'
import type { Product } from '../types'

const notificationsApi = new NotificationsApi()
const productsApi = new ProductsApi()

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

  const rows = []
  for (let i = 0; i < filtered.length; i += 2) {
    rows.push(
      <div key={`products-${i}`} className="grid grid-cols-2 gap-3 mb-3">
        {filtered.slice(i, i + 2).map((p) => (
          <ProductCard key={p.id} product={p} />
        ))}
      </div>,
    )
  }

  return (
    <>
      <div className="max-w-lg mx-auto px-4">
        <div className="pt-6 pb-4">
          <button onClick={() => setSheetOpen(true)} className="flex items-center gap-1 text-left group mb-1">
            <FiMapPin size={13} className="text-orange-500 shrink-0" />
            <span className="text-sm font-semibold text-gray-800 truncate max-w-[200px] leading-tight">{locationLabel}</span>
            <FiChevronDown size={13} className="text-gray-400 shrink-0" />
          </button>
          {status === 'granted' && location && (
            <p className="text-xs text-gray-400 mb-0.5 truncate max-w-[240px]">Delivering to this location</p>
          )}
          <div className="flex items-center justify-between mt-1">
            <h1 className="text-2xl font-bold text-gray-900">
              {user ? `Hey ${user.name.split(' ')[0]} 👋` : 'Fresh meals for your pet 🐾'}
            </h1>
            {user && (
              <button
                onClick={() => navigate('/notifications')}
                className="relative p-2 rounded-full hover:bg-gray-100 transition-colors"
              >
                <FiBell size={22} className="text-gray-700" />
                {unread > 0 && (
                  <span className="absolute top-1 right-1 w-4 h-4 bg-orange-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center leading-none">
                    {unread > 9 ? '9+' : unread}
                  </span>
                )}
              </button>
            )}
          </div>
          <p className="text-gray-400 text-sm mt-0.5">What would your furry friend like today?</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
          <a
            href={WHATSAPP_ORDER_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="block rounded-2xl overflow-hidden active:opacity-80 transition-opacity"
          >
            <img src={`${import.meta.env.BASE_URL}heroaa.jpg`} alt="Order on WhatsApp" className="w-full h-full object-cover" />
          </a>
          <button
            onClick={() => navigate('/premium')}
            className="block rounded-2xl overflow-hidden active:opacity-80 transition-opacity w-full p-0 border-0 bg-transparent cursor-pointer"
          >
            <img src={`${import.meta.env.BASE_URL}herob.jpg`} alt="My Pet" className="w-full h-full object-cover" />
          </button>
        </div>

        <div className="relative mb-5">
          <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
          <input
            type="text"
            placeholder="Search products..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-3 bg-white rounded-2xl border border-gray-100 shadow-sm text-sm outline-none focus:border-orange-300 transition-colors"
          />
        </div>

        {loading ? (
          <Spinner fullPage />
        ) : error ? (
          <div className="text-center py-16">
            <p className="text-4xl mb-3">🐾</p>
            <p className="text-gray-500">{error}</p>
            <button onClick={() => window.location.reload()} className="mt-4 text-orange-500 font-medium">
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
            <p className="text-xs text-gray-400 mb-3">{filtered.length} items available</p>
            {rows}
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
