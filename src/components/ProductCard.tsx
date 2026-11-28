import { FiMinus, FiPlus } from 'react-icons/fi'
import FadeImage from './FadeImage'
import { useCart } from '../context/CartContext'
import { useToast } from '../context/ToastContext'
import { toRupees } from '../lib/money'
import type { Product } from '../types'

export default function ProductCard({ product }: { product: Product }) {
  const { items, addProductItem, updateQuantity, removeItem } = useCart()
  const { showToast } = useToast()
  const qty = items.find((i) => i.product?.id === product.id)?.quantity ?? 0

  function add() {
    addProductItem(product)
    showToast(product.name)
  }
  function increment() {
    updateQuantity(product.id, qty + 1)
  }
  function decrement() {
    if (qty === 1) removeItem(product.id)
    else updateQuantity(product.id, qty - 1)
  }

  return (
    <div className="lift group w-full bg-white rounded-2xl shadow-sm overflow-hidden flex flex-col">
      <div className="relative overflow-hidden">
        {product.imageUrl ? (
          <FadeImage
            src={product.imageUrl}
            alt={product.name}
            className="w-full h-40 md:h-48 object-cover group-hover:scale-105"
            onError={(e) => {
              ;(e.target as HTMLImageElement).src = 'https://placehold.co/400x200/f97316/white?text=🐾'
            }}
          />
        ) : (
          <div className="w-full h-40 md:h-48 bg-gray-100 flex items-center justify-center">
            <span className="text-4xl">🛍️</span>
          </div>
        )}
      </div>
      <div className="p-3 flex flex-col gap-1 flex-1">
        <h3 className="font-bold text-gray-800 text-sm md:text-[15px] leading-tight">{product.name}</h3>
        {product.description ? <p className="text-gray-400 text-xs line-clamp-2">{product.description}</p> : null}
        <div className="flex items-center justify-between mt-auto pt-2">
          <span className="font-bold text-gray-900 text-sm">₹{toRupees(product.price)}</span>
          {qty === 0 ? (
            <button
              onClick={add}
              className="flex items-center gap-1 bg-orange-500 hover:bg-orange-600 hover:shadow-md hover:shadow-orange-200 text-white text-xs font-semibold px-3 py-1.5 rounded-full transition-colors"
            >
              <FiPlus size={13} /> Add
            </button>
          ) : (
            <div className="flex items-center gap-2 bg-orange-500 rounded-full px-1 py-1 animate-pop">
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
