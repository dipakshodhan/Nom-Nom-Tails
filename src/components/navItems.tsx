import type { ReactNode } from 'react'
import { FiHome, FiShoppingCart, FiUser } from 'react-icons/fi'
import { GiPawPrint, GiSittingDog } from 'react-icons/gi'

export interface NavItem {
  to: string
  label: string
  icon: (size: number) => ReactNode
  isCart?: boolean
}

export const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Home', icon: (s) => <FiHome size={s} /> },
  { to: '/premium', label: 'My Pet', icon: (s) => <GiSittingDog size={s} /> },
  { to: '/cart', label: 'Cart', icon: (s) => <FiShoppingCart size={s} />, isCart: true },
  { to: '/kindness', label: 'Kindness', icon: (s) => <GiPawPrint size={s} /> },
  { to: '/profile', label: 'Account', icon: (s) => <FiUser size={s} /> },
]

export function CartBadge({ count, className = '' }: { count: number; className?: string }) {
  if (count <= 0) return null
  return (
    <span
      key={count}
      className={`bg-orange-500 text-cocoa text-[10px] font-bold w-4 h-4 rounded-full flex items-center justify-center animate-pop ${className}`}
    >
      {count > 9 ? '9+' : count}
    </span>
  )
}
