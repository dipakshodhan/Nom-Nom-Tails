import type React from 'react'
import { useEffect, useState } from 'react'
import ProductCard from '../components/ProductCard'
import { ProductsApi } from '../lib/api'
import type { Product } from '../types'
import { Link, useNavigate } from 'react-router-dom'
import PincodeChecker from '../components/PincodeChecker'
import { FiMinus, FiPlus, FiShoppingBag, FiTrash2 } from 'react-icons/fi'
import { useAuth } from '../context/AuthContext'
import { shownLinePrice, useCart } from '../context/CartContext'
import { rupees } from '../lib/sizing'
import { addonsText, lineId } from '../lib/addons'
import { showFallbackImage } from '../lib/fallbackImage'
import EmptyArt from '../components/EmptyArt'
import PageHero from '../components/PageHero'
import VetNote from '../components/VetNote'
import Puppy from '../components/Puppy'

const productsApi = new ProductsApi()

/** A few dishes to add straight from an empty cart. */
function PopularPicks() {
  const [picks, setPicks] = useState<Product[]>([])
  useEffect(() => {
    productsApi.list().then((l) => setPicks(l.filter((p) => p.isActive).slice(0, 4))).catch(() => {})
  }, [])
  if (!picks.length) return null
  return (
    <section className="w-full mt-8 text-left">
      <h3 className="font-display font-extrabold text-cocoa text-lg mb-3">Popular picks</h3>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {picks.map((p) => (
          <div key={p.id} className="flex">
            <ProductCard product={p} />
          </div>
        ))}
      </div>
    </section>
  )
}

export default function Cart() {
  const { items, updateQuantity, removeItem, totalItems, totalPrice, deliveryFee } = useCart()
  const payable = totalPrice + deliveryFee
  const { token } = useAuth()
  const navigate = useNavigate()

  if (items.length === 0) {
    return (
      <div className="max-w-lg md:max-w-3xl mx-auto px-4 pt-8 pb-4 flex flex-col items-center text-center">
        <EmptyArt />
        <h2 className="text-xl font-bold text-gray-800 mb-2">Your cart is empty</h2>
        <p className="text-gray-400 text-sm mb-6 text-center">Fresh bowls for your furbaby are a tap away.</p>
        <button
          onClick={() => navigate('/')}
          className="bg-cocoa hover:bg-cocoa-soft text-white font-semibold px-6 py-3 rounded-2xl transition-colors"
        >
          Browse menu
        </button>
        <PopularPicks />
        <VetNote className="mt-6 w-full text-left" />
      </div>
    )
  }

  return (
    <div className="max-w-lg md:max-w-2xl lg:max-w-5xl mx-auto px-4 md:px-6">
      <PageHero
        wide
        className="mb-4 md:pt-6"
        eyebrow={`${totalItems} item${totalItems === 1 ? '' : 's'}`}
        title="Your cart"
        sub="Cooked fresh, delivered to your door."
        art={<Puppy peek size={96} className="pup-peek-in w-[84px] md:w-[104px] h-auto" />}
      />
      <div className="lg:grid lg:grid-cols-[1fr_360px] lg:gap-8 lg:items-start">
      <div className="flex flex-col gap-3 mb-5">
        {items.map((item, idx) => {
          const thing = item.dish ?? item.product!
          const { quantity } = item
          const line = lineId(item)
          return (
            <div key={line} className="stagger bg-white rounded-3xl ring-1 ring-orange-100 p-3 md:p-4 flex items-center gap-3 md:gap-4 shadow-sm" style={{ '--i': idx } as React.CSSProperties}>
              {thing.imageUrl ? (
                <img
                  src={thing.imageUrl}
                  alt={thing.name}
                  className="w-16 h-16 rounded-xl object-cover flex-shrink-0"
                  onError={showFallbackImage}
                />
              ) : (
                <div className="w-16 h-16 rounded-xl bg-gray-100 flex items-center justify-center flex-shrink-0">
                  <FiShoppingBag size={24} className="text-orange-700" aria-hidden />
                </div>
              )}
              <div className="flex-1 min-w-0">
                <h3 className="font-semibold text-gray-800 text-sm truncate">{thing.name}</h3>
                {item.portion && (
                  <p className="text-xs text-gray-500 leading-snug">
                    Trial day · {item.portion.sizeName} · {item.portion.styleLabel} · {item.portion.mealsPerDay} × {Math.round(item.portion.mealGrams)} g
                  </p>
                )}
                {item.addons?.length ? <p className="text-xs text-orange-700 font-medium leading-snug">+ {addonsText(item.addons)}</p> : null}
                <p key={quantity} className="text-orange-700 font-bold text-sm mt-0.5 animate-fade-in">₹{rupees(shownLinePrice(item, items))}</p>
              </div>
              <div className="flex items-center gap-2">
                {!item.portion && (
                <div className="flex items-center gap-1.5 bg-gray-50 rounded-full px-2 py-1 border border-gray-100">
                  <button
                    onClick={() => updateQuantity(line, quantity - 1)}
                    aria-label={`One less ${thing.name}`}
                    className="text-gray-500 hover:text-orange-700 transition-colors"
                  >
                    <FiMinus size={13} />
                  </button>
                  <span key={quantity} className="text-sm font-semibold w-4 text-center animate-pop">{quantity}</span>
                  <button
                    onClick={() => updateQuantity(line, quantity + 1)}
                    aria-label={`One more ${thing.name}`}
                    className="text-gray-500 hover:text-orange-700 transition-colors"
                  >
                    <FiPlus size={13} />
                  </button>
                </div>
                )}
                <button onClick={() => removeItem(line)} aria-label={`Remove ${thing.name}`} className="text-red-400 hover:text-red-500 transition-colors p-1">
                  <FiTrash2 size={15} />
                </button>
              </div>
            </div>
          )
        })}
        <VetNote className="mt-1" />
      </div>
      <div className="lg:sticky lg:top-24">
      <PincodeChecker title="Check delivery to your pincode" compact className="mb-4">
        <Link to="/delivery-areas" className="inline-block mt-2 text-xs font-semibold text-orange-700 hover:underline">
          See all delivery areas
        </Link>
      </PincodeChecker>
      <div className="bg-white rounded-3xl ring-1 ring-orange-100 p-4 md:p-5 shadow-sm mb-6">
        <h3 className="font-display font-extrabold text-cocoa text-lg mb-3">Bill summary</h3>
        <div className="flex flex-col gap-2 text-sm">
          <div className="flex justify-between text-gray-600">
            <span>Subtotal</span>
            <span>₹{rupees(payable)}</span>
          </div>
          <div className="flex justify-between text-gray-600">
            <span>Delivery</span>
            <span className="font-semibold text-emerald-700">Included</span>
          </div>
          <div className="border-t border-gray-100 pt-2 mt-1 flex justify-between font-bold text-gray-900">
            <span>Total</span>
            <span>₹{rupees(payable)}</span>
          </div>
        </div>
      </div>
      {/* On phones the checkout button stays in reach above the tab bar. */}
      <div className="h-16 md:hidden" aria-hidden />
      <div
        className="vt-cart-bar fixed md:static left-4 right-4 z-40 md:z-auto bottom-[calc(env(safe-area-inset-bottom)+4.25rem)]"
      >
      <button
        onClick={() => {
          if (!token) {
            navigate('/login', { state: { from: '/checkout' } })
            return
          }
          navigate('/checkout')
        }}
        className="w-full bg-cocoa hover:bg-cocoa-soft text-white font-bold py-4 rounded-2xl flex items-center justify-center gap-2 transition-colors text-base shadow-lg shadow-cocoa/15"
      >
        <FiShoppingBag size={18} />
        Proceed to checkout · ₹{rupees(payable)}
      </button>
      </div>
      </div>
      </div>
    </div>
  )
}
