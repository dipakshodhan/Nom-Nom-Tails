import { Link, NavLink } from 'react-router-dom'
import { useCart } from '../context/CartContext'
import { CartBadge, NAV_ITEMS } from './navItems'

/** Tablet and desktop header. */
export default function TopNav() {
  const { totalItems } = useCart()
  return (
    <header
      className="hidden md:block sticky top-0 z-40 bg-white/80 backdrop-blur-lg border-b border-gray-200/70"
      style={{ paddingTop: 'env(safe-area-inset-top)' }}
    >
      <div className="max-w-6xl mx-auto px-6 h-16 flex items-center gap-6">
        <Link to="/" className="flex items-center gap-2.5 shrink-0 group">
          <img
            src={`${import.meta.env.BASE_URL}nomnomlogo_192.png`}
            alt=""
            className="w-9 h-9 rounded-xl shadow-sm group-hover:animate-wiggle"
          />
          <span className="text-lg font-extrabold text-gray-900 tracking-tight">
            Nom Nom <span className="text-orange-500">Tails</span>
          </span>
        </Link>
        <nav className="ml-auto flex items-center gap-1">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                `relative flex items-center gap-2 px-3.5 py-2 rounded-full text-sm font-semibold transition-colors ${
                  isActive ? 'bg-orange-500 text-white shadow-sm shadow-orange-200' : 'text-gray-600 hover:bg-orange-50 hover:text-orange-600'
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
