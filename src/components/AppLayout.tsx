import { useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { FiDownload } from 'react-icons/fi'
import { usePwaInstall } from '../hooks/usePwaInstall'
import BottomNav from './BottomNav'
import InstallPrompt from './InstallPrompt'
import TopNav from './TopNav'

export default function AppLayout() {
  const { canInstall } = usePwaInstall()
  const [showInstall, setShowInstall] = useState(false)
  const { pathname } = useLocation()
  return (
    <div className="min-h-screen bg-gray-50">
      <TopNav />
      {canInstall && (
        <button
          onClick={() => setShowInstall(true)}
          className="fixed right-4 top-[calc(env(safe-area-inset-top)+1rem)] z-30 bg-orange-400 hover:bg-orange-500 text-white w-10 h-10 rounded-full shadow-lg flex items-center justify-center transition-colors animate-pop md:top-auto md:bottom-6 md:right-6 md:w-12 md:h-12"
          aria-label="Install app"
        >
          <FiDownload size={18} />
        </button>
      )}
      {/* Keyed on the path so each tab change replays the entrance animation. */}
      <div key={pathname} className="pb-24 md:pb-12 animate-page-in">
        <Outlet />
      </div>
      <InstallPrompt open={showInstall} onClose={() => setShowInstall(false)} />
      <BottomNav />
    </div>
  )
}
