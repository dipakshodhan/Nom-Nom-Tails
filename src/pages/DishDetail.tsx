import { useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { FiArrowLeft, FiMinus, FiPlus } from 'react-icons/fi'
import { useCart } from '../context/CartContext'
import { useToast } from '../context/ToastContext'
import { toRupees } from '../lib/money'
import type { Dish } from '../types'

export default function DishDetail() {
  const navigate = useNavigate()
  const dish = (useLocation().state as { dish?: Dish } | null)?.dish ?? null
  const { items, addItem, updateQuantity, removeItem } = useCart()
  const { showToast } = useToast()

  useEffect(() => {
    if (!dish) navigate('/', { replace: true })
  }, [dish, navigate])
  if (!dish) return null

  const qty = items.find((i) => i.dish?.id === dish.id)?.quantity ?? 0
  const add = () => {
    addItem(dish)
    showToast(dish.name)
  }
  const increment = () => updateQuantity(dish.id, qty + 1)
  const decrement = () => (qty === 1 ? removeItem(dish.id) : updateQuantity(dish.id, qty - 1))

  return (
    <div className="min-h-screen bg-gray-100 flex justify-center">
      <div className="w-full max-w-sm bg-gray-50 relative">
        <div className="relative">
          <img
            src={dish.imageUrl}
            alt={dish.name}
            className="w-full h-72 object-cover"
            onError={(e) => {
              ;(e.target as HTMLImageElement).src = 'https://placehold.co/600x300/f97316/white?text=🐾'
            }}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent" />
          <button
            onClick={() => navigate(-1)}
            className="absolute top-4 left-4 w-9 h-9 bg-white/90 backdrop-blur-sm rounded-full flex items-center justify-center shadow-md"
          >
            <FiArrowLeft size={18} className="text-gray-800" />
          </button>
        </div>
        <div className="bg-white rounded-t-3xl -mt-5 relative z-10 px-5 pt-6 pb-32">
          <div className="flex items-start justify-between gap-3 mb-3">
            <h1 className="text-2xl font-black text-gray-900 leading-tight flex-1">{dish.name}</h1>
            <span className="text-2xl font-black text-orange-500 flex-shrink-0">₹{toRupees(dish.price)}</span>
          </div>
          <p className="text-gray-500 text-sm leading-relaxed mb-6">{dish.description}</p>
          <div className="border-t border-gray-100 mb-5" />
          <div className="flex flex-wrap gap-2 mb-6">
            <span className="text-xs bg-orange-50 text-orange-600 px-3 py-1 rounded-full border border-orange-100 font-medium">
              🐾 Pet-friendly
            </span>
            <span className="text-xs bg-green-50 text-green-600 px-3 py-1 rounded-full border border-green-100 font-medium">
              ✓ Fresh daily
            </span>
            {!dish.isActive && (
              <span className="text-xs bg-red-50 text-red-500 px-3 py-1 rounded-full border border-red-100 font-medium">
                Currently unavailable
              </span>
            )}
          </div>
        </div>
        <div
          className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-100 px-5 py-4 z-20"
          style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 16px)' }}
        >
          <div className="max-w-sm mx-auto flex items-center justify-between gap-4">
            <div>
              <p className="text-xs text-gray-400">Total</p>
              <p className="text-lg font-black text-gray-900">
                ₹{toRupees(dish.price * Math.max(qty, 1))}
                {qty > 1 && <span className="text-sm font-normal text-gray-400 ml-1">× {qty}</span>}
              </p>
            </div>
            {qty === 0 ? (
              <button
                disabled={!dish.isActive}
                onClick={add}
                className="flex-1 max-w-[200px] bg-orange-500 hover:bg-orange-600 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold py-3.5 rounded-2xl transition-colors flex items-center justify-center gap-2"
              >
                <FiPlus size={16} /> Add to Cart
              </button>
            ) : (
              <div className="flex items-center gap-3 bg-orange-500 rounded-2xl px-4 py-3">
                <button
                  onClick={decrement}
                  className="w-7 h-7 flex items-center justify-center rounded-full bg-white/20 hover:bg-white/30 transition-colors"
                >
                  <FiMinus size={14} className="text-white" />
                </button>
                <span className="text-white font-black text-lg min-w-[24px] text-center">{qty}</span>
                <button
                  onClick={increment}
                  className="w-7 h-7 flex items-center justify-center rounded-full bg-white/20 hover:bg-white/30 transition-colors"
                >
                  <FiPlus size={14} className="text-white" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
