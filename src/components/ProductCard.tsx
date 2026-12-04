import { FiMinus, FiPlus } from 'react-icons/fi'
import { Link, useViewTransitionState } from 'react-router-dom'
import FadeImage from './FadeImage'
import { useCart } from '../context/CartContext'
import { useToast } from '../context/ToastContext'
import { toRupees } from '../lib/money'
import { tap } from '../lib/haptics'
import { pawBurst } from '../lib/pawFx'
import type React from 'react'
import type { Product } from '../types'
import { showFallbackImage } from '../lib/fallbackImage'

export default function ProductCard({ product }: { product: Product }) {
  const { items, addProductItem, updateQuantity, removeItem } = useCart()
  const { showToast } = useToast()
  const qty = items.find((i) => i.product?.id === product.id)?.quantity ?? 0
  const href = `/dish/${product.slug || product.id}`
  // While opening (or coming back from) this dish, its photo morphs into the dish page's photo.
  const morphing = useViewTransitionState(href)

  function add(e: React.MouseEvent<HTMLButtonElement>) {
    addProductItem(product)
    tap()
    pawBurst(e.currentTarget)
    showToast(product.name)
  }
  function increment() {
    tap(6)
    updateQuantity(product.id, qty + 1)
  }
  function decrement() {
    if (qty === 1) removeItem(product.id)
    else updateQuantity(product.id, qty - 1)
  }

  return (
    <div className="lift group w-full bg-white rounded-2xl shadow-sm overflow-hidden flex flex-col">
      <Link to={href} state={{ product }} className="relative overflow-hidden block" aria-label={`${product.name}: ingredients and details`}>
        {product.imageUrl ? (
          <FadeImage
            src={product.imageUrl}
            alt={product.name}
            className="w-full h-40 md:h-48 object-cover group-hover:scale-105"
            style={morphing ? { viewTransitionName: 'dish-hero' } : undefined}
            onError={showFallbackImage}
          />
        ) : (
          <div className="w-full h-40 md:h-48 bg-gray-100 flex items-center justify-center">
            <span className="text-4xl">🛍️</span>
          </div>
        )}
        {(product.ingredients?.length ?? 0) > 0 && (
          <span className="absolute bottom-2 left-2 bg-white/90 text-cocoa text-[10px] font-semibold px-2 py-0.5 rounded-full backdrop-blur-sm">
            See what's inside
          </span>
        )}
      </Link>
      <div className="p-3 flex flex-col gap-1 flex-1">
        <Link to={href} state={{ product }} className="font-bold text-gray-800 text-sm md:text-[15px] leading-tight hover:text-orange-700">
          {product.name}
        </Link>
        {product.description ? <p className="text-gray-400 text-xs line-clamp-2">{product.description}</p> : null}
        <div className="flex items-center justify-between mt-auto pt-2">
          {product.sizing ? (
            <span className="text-sm text-gray-900">
              <span className="text-[11px] text-gray-500">from </span>
              <span className="font-bold">₹{toRupees(product.price + product.sizing.deliveryFeePerDay)}</span>
              <span className="text-[11px] text-gray-500">/day</span>
            </span>
          ) : (
            <span className="font-bold text-gray-900 text-sm">₹{toRupees(product.price)}</span>
          )}
          {product.sizing || product.addons?.length ? (
            // Priced by the dog's weight, or has add-ons: the size and extras are picked on the dish page.
            <Link
              to={href}
              state={{ product }}
              className="flex items-center gap-1 bg-orange-500 hover:bg-orange-600 text-cocoa text-xs font-semibold px-3 py-1.5 rounded-full transition-colors"
            >
              {product.sizing ? 'Pick size' : 'Customise'}
            </Link>
          ) : qty === 0 ? (
            <button
              onClick={add}
              className="flex items-center gap-1 bg-orange-500 hover:bg-orange-600 hover:shadow-md hover:shadow-orange-200 text-cocoa text-xs font-semibold px-3 py-1.5 rounded-full transition-colors"
            >
              <FiPlus size={13} /> Add
            </button>
          ) : (
            <div className="flex items-center gap-2 bg-cocoa rounded-full px-1 py-1 animate-pop">
              <button
                onClick={decrement}
                className="w-6 h-6 flex items-center justify-center rounded-full bg-white/20 hover:bg-white/30 transition-colors"
              >
                <FiMinus size={12} className="text-white" />
              </button>
              <span key={qty} className="text-white text-xs font-bold min-w-[16px] text-center animate-pop">{qty}</span>
              <button
                onClick={increment}
                className="w-6 h-6 flex items-center justify-center rounded-full bg-white/20 hover:bg-white/30 transition-colors"
              >
                <FiPlus size={12} className="text-white" />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
