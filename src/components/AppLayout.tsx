import { useState } from 'react'
import { Outlet } from 'react-router-dom'
import { FiDownload } from 'react-icons/fi'
import { usePwaInstall } from '../hooks/usePwaInstall'
import BottomNav from './BottomNav'
import InstallPrompt from './InstallPrompt'

export default function AppLayout() {
  const { canInstall } = usePwaInstall()
  const [showInstall, setShowInstall] = useState(false)
  return (
    <div className="min-h-screen bg-gray-50">
      {canInstall && (
        <button
          onClick={() => setShowInstall(true)}
          className="fixed top-4 right-4 z-30 bg-orange-400 hover:bg-orange-500 text-white w-10 h-10 rounded-full shadow-lg flex items-center justify-center transition-colors"
          aria-label="Install app"
        >
          <FiDownload size={18} />
        </button>
      )}
      <div className="pb-20">
        <Outlet />
      </div>
      <InstallPrompt open={showInstall} onClose={() => setShowInstall(false)} />
      <BottomNav />
    </div>
  )
}
