import { useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { FiDownload } from 'react-icons/fi'
import { useCart } from '../context/CartContext'
import { usePwaInstall } from '../hooks/usePwaInstall'
import BottomNav from './BottomNav'
import InstallBanner from './InstallBanner'
import InstallPrompt from './InstallPrompt'
import SiteFooter from './SiteFooter'
import StickyCartBar from './StickyCartBar'
import TopNav from './TopNav'

// Screens with their own checkout button don't need the phone cart bar.
const NO_CART_BAR = ['/cart', '/checkout']

export default function AppLayout() {
  const { canInstall } = usePwaInstall()
  const [showInstall, setShowInstall] = useState(false)
  const { pathname } = useLocation()
  const { totalItems } = useCart()
  const cartBar = totalItems > 0 && !NO_CART_BAR.includes(pathname)
  return (
    <div className="min-h-screen bg-gray-50">
      <TopNav />
      {/* On phones the round install button sits only on Home: elsewhere it would cover the page header's
          own buttons (Share, search). Account > Install app and the install banner cover the other pages.
          On phones it scrolls away with the page, so it never covers dish prices or Add buttons. */}
      {canInstall && (
        <button
          onClick={() => setShowInstall(true)}
          className={`${pathname === '/' ? 'flex' : 'hidden md:flex'} absolute md:fixed right-4 top-[calc(env(safe-area-inset-top)+1rem)] z-30 bg-cocoa hover:bg-cocoa-soft text-white w-10 h-10 rounded-full shadow-lg items-center justify-center transition-colors animate-pop md:top-auto md:bottom-6 md:right-6 md:w-12 md:h-12`}
          aria-label="Install app"
        >
          <FiDownload size={18} />
        </button>
      )}
      {/* Keyed on the path so each tab change replays the entrance animation. */}
      <div key={pathname} className={`${cartBar ? 'pb-40' : 'pb-24'} md:pb-12 animate-page-in`}>
        <Outlet />
        <SiteFooter />
      </div>
      <InstallPrompt open={showInstall} onClose={() => setShowInstall(false)} />
      {cartBar && <StickyCartBar />}
      {!showInstall && <InstallBanner onShowSteps={() => setShowInstall(true)} aboveCartBar={cartBar} />}
      <BottomNav />
    </div>
  )
}
