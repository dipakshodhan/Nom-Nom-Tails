import { useNavigate } from 'react-router-dom'
import { FiChevronRight, FiShoppingBag } from 'react-icons/fi'
import { useAuth } from '../context/AuthContext'
import { useCart } from '../context/CartContext'
import { toRupees } from '../lib/money'
import Puppy from './Puppy'

/** Phone-only bar above the tab bar with the cart's running total and a checkout button. */
export default function StickyCartBar() {
  const { totalItems, totalPrice, deliveryFee } = useCart()
  // Prices always include delivery, so the running total does too.
  const shown = totalPrice + deliveryFee
  const { user } = useAuth()
  const navigate = useNavigate()
  if (totalItems === 0) return null
  const checkout = () => (user ? navigate('/checkout') : navigate('/login', { state: { from: '/checkout' } }))
  return (
    <div
      className="vt-cart-bar md:hidden fixed left-3 right-3 z-40 animate-fade-up"
      style={{ bottom: 'calc(env(safe-area-inset-bottom) + 4.25rem)' }}
    >
      <Puppy peek size={44} className="absolute right-8 -top-[28px] pointer-events-none" />
      <div className="relative flex items-center gap-2 bg-cocoa text-white rounded-2xl pl-2 pr-1.5 py-1.5 shadow-xl shadow-cocoa/25">
        <button onClick={() => navigate('/cart')} className="flex items-center gap-2.5 flex-1 min-w-0 text-left py-1 pl-1" aria-label="View cart">
          <span className="relative w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
            <FiShoppingBag size={17} />
            <span
              key={totalItems}
              className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-orange-500 text-cocoa text-[10px] font-bold flex items-center justify-center animate-pop"
            >
              {totalItems}
            </span>
          </span>
          <span className="min-w-0">
            <span key={shown} className="block font-display text-lg leading-none animate-fade-in">
              ₹{toRupees(shown)}
            </span>
            <span className="block text-[11px] text-white/60">
              {totalItems} item{totalItems === 1 ? '' : 's'} · view cart
            </span>
          </span>
        </button>
        <button
          onClick={checkout}
          className="shrink-0 flex items-center gap-1 bg-orange-500 hover:bg-orange-400 text-cocoa font-bold text-sm px-4 py-2.5 rounded-xl transition-colors"
        >
          Checkout <FiChevronRight size={16} />
        </button>
      </div>
    </div>
  )
}
