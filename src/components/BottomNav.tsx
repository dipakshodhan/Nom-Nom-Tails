import { NavLink } from 'react-router-dom'
import { useCart } from '../context/CartContext'
import { CartBadge, NAV_ITEMS } from './navItems'

/** Phone tab bar. Hidden from tablet width up, where TopNav takes over. */
export default function BottomNav() {
  const { totalItems } = useCart()
  return (
    <nav
      className="vt-bottom-nav md:hidden fixed bottom-0 left-0 right-0 z-50 bg-white/90 backdrop-blur-lg border-t border-gray-200/80 flex"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      {NAV_ITEMS.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.to === '/'}
          className={({ isActive }) =>
            `group flex-1 flex flex-col items-center justify-center py-2 gap-0.5 text-xs transition-colors ${
              isActive ? 'text-orange-700 font-semibold' : 'text-gray-400'
            }`
          }
        >
          {({ isActive }) => (
            <>
              <span className="relative flex items-center justify-center">
                <span
                  className={`absolute -inset-x-3 -inset-y-1 rounded-full bg-orange-100 transition-all duration-300 ease-[var(--ease-spring)] ${
                    isActive ? 'opacity-100 scale-100' : 'opacity-0 scale-50'
                  }`}
                />
                <span
                  // The cart icon wags each time something goes in.
                  key={item.isCart ? `cart-${totalItems}` : undefined}
                  className={`relative transition-transform duration-300 ${isActive || (item.isCart && totalItems > 0) ? 'animate-wiggle' : ''} ${isActive ? '-translate-y-px' : ''}`}
                >
                  {item.icon(22)}
                </span>
                {item.isCart && <CartBadge count={totalItems} className="absolute -top-1.5 -right-2" />}
              </span>
              <span>{item.label}</span>
            </>
          )}
        </NavLink>
      ))}
    </nav>
  )
}
