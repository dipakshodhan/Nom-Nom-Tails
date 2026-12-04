import { FiMapPin } from 'react-icons/fi'
import { Link, NavLink } from 'react-router-dom'
import { useCart } from '../context/CartContext'
import BrandLogo from './BrandLogo'
import { CartBadge, NAV_ITEMS } from './navItems'

/** Tablet and desktop header. */
export default function TopNav() {
  const { totalItems } = useCart()
  return (
    <header
      className="vt-top-nav hidden md:block sticky top-0 z-40 bg-white/80 backdrop-blur-lg border-b border-gray-200/70"
      style={{ paddingTop: 'env(safe-area-inset-top)' }}
    >
      <div className="max-w-6xl mx-auto px-6 h-16 flex items-center gap-6">
        <Link to="/" className="flex items-center gap-2.5 shrink-0 group">
          <BrandLogo className="h-10 w-auto transition-transform duration-300 group-hover:scale-[1.03]" />
        </Link>
        <NavLink
          to="/delivery-areas"
          className={({ isActive }) =>
            `ml-auto flex items-center gap-1.5 px-3 py-2 rounded-full text-sm font-semibold transition-colors ${
              isActive ? 'text-orange-700 bg-orange-50' : 'text-gray-600 hover:bg-orange-50 hover:text-orange-700'
            }`
          }
        >
          <FiMapPin size={16} /> <span className="hidden lg:inline">Delivery areas</span>
        </NavLink>
        <nav className="flex items-center gap-1">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                `relative flex items-center gap-2 px-3.5 py-2 rounded-full text-sm font-semibold transition-colors ${
                  isActive ? 'bg-orange-500 text-cocoa shadow-sm shadow-orange-200' : 'text-gray-600 hover:bg-orange-50 hover:text-orange-700'
                }`
              }
            >
              <span className="relative">
                {item.icon(17)}
                {item.isCart && <CartBadge count={totalItems} className="absolute -top-2 -right-2.5 ring-2 ring-white" />}
              </span>
              <span className="hidden lg:inline">{item.label}</span>
            </NavLink>
          ))}
        </nav>
      </div>
    </header>
  )
}
