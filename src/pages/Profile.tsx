import ConfirmEmailNudge from '../components/ConfirmEmailNudge'
import { ShareSheet } from '../components/ShareButton'
import { pageUrl, WEBSITE_SHARE } from '../lib/share'
import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  FiBell,
  FiCalendar,
  FiCamera,
  FiChevronRight,
  FiClock,
  FiDownload,
  FiHeadphones,
  FiHeart,
  FiLogOut,
  FiMapPin,
  FiRefreshCw,
  FiSettings,
  FiTruck,
  FiUser,
  FiXCircle,
  FiShare2,
  FiFileText,
  FiPhone,
} from 'react-icons/fi'
import { Link } from 'react-router-dom'
import { POLICY_LINKS } from '../lib/policies'
import InstallPrompt from '../components/InstallPrompt'
import InviteFriendsCard from '../components/InviteFriendsCard'
import KindnessImpactCard from '../components/KindnessImpactCard'
import { GiSittingDog } from 'react-icons/gi'
import { useAuth } from '../context/AuthContext'
import { usePwaInstall } from '../hooks/usePwaInstall'
import EmptyArt from '../components/EmptyArt'

export default function Profile() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [confirmLogout, setConfirmLogout] = useState(false)
  const { canInstall } = usePwaInstall()
  const [showInstall, setShowInstall] = useState(false)
  const [showShare, setShowShare] = useState(false)

  if (!user) {
    return (
      <div className="min-h-[calc(100svh-7rem)] bg-gray-50 flex flex-col items-center justify-center px-6 text-center">
        <EmptyArt />
        <h2 className="text-2xl font-bold text-gray-900 mb-2">Welcome to Nom Nom Tails</h2>
        <p className="text-gray-400 text-sm mb-8">Login or create an account to manage your orders and profile</p>
        <button
          onClick={() => navigate('/login')}
          className="w-full max-w-xs bg-cocoa hover:bg-cocoa-soft text-white font-bold py-3.5 rounded-2xl transition-colors mb-3 shadow-lg shadow-cocoa/15"
        >
          Login
        </button>
        <button
          onClick={() => navigate('/signup')}
          className="w-full max-w-xs border-2 border-orange-400 text-orange-700 font-bold py-3.5 rounded-2xl transition-colors"
        >
          Create Account
        </button>
        <nav aria-label="Policies" className="mt-8 flex flex-wrap justify-center gap-x-4 gap-y-2 text-xs max-w-xs">
          {POLICY_LINKS.map((l) => (
            <Link key={l.to} to={l.to} className="font-medium text-gray-500 hover:text-orange-700 underline">
              {l.label}
            </Link>
          ))}
        </nav>
      </div>
    )
  }

  const doLogout = () => {
    logout()
    navigate('/')
  }

  const orderShortcuts: { label: string; icon: ReactNode; color: string; filter: string | null }[] = [
    { label: 'Pending', icon: <FiClock size={22} />, color: 'bg-amber-100 text-amber-500', filter: 'PENDING' },
    { label: 'Delivered', icon: <FiTruck size={22} />, color: 'bg-green-100 text-green-500', filter: 'DELIVERED' },
    { label: 'Processing', icon: <FiRefreshCw size={22} />, color: 'bg-blue-100 text-blue-500', filter: 'CONFIRMED' },
    { label: 'Cancelled', icon: <FiXCircle size={22} />, color: 'bg-red-100 text-red-500', filter: 'CANCELLED' },
    { label: 'Wishlist', icon: <FiHeart size={22} />, color: 'bg-pink-100 text-pink-500', filter: null },
    { label: 'Support', icon: <FiHeadphones size={22} />, color: 'bg-purple-100 text-purple-500', filter: null },
  ]

  const menu: { icon: ReactNode; label: string; action: () => void }[] = [
    { icon: <GiSittingDog size={18} />, label: 'My Pets', action: () => navigate('/pets') },
    { icon: <FiCalendar size={18} />, label: 'My Meal Plans', action: () => navigate('/subscriptions') },
    { icon: <FiUser size={18} />, label: 'Edit Profile', action: () => navigate('/profile/edit') },
    { icon: <FiMapPin size={18} />, label: 'Shipping Address', action: () => navigate('/profile/address') },
    { icon: <FiBell size={18} />, label: 'Notifications', action: () => navigate('/profile/notifications') },
    { icon: <FiSettings size={18} />, label: 'Settings', action: () => navigate('/profile/settings') },
    ...(canInstall ? [{ icon: <FiDownload size={18} />, label: 'Install App', action: () => setShowInstall(true) }] : []),
    { icon: <FiShare2 size={18} />, label: 'Share Nom Nom Tails', action: () => setShowShare(true) },
    { icon: <FiPhone size={18} />, label: 'Contact Us', action: () => navigate('/contact') },
    { icon: <FiFileText size={18} />, label: 'Policies & Terms', action: () => navigate('/policies') },
  ]

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="relative bg-orange-500 kibble pt-10 md:pt-14 pb-20 px-4 text-center overflow-hidden">
        <div className="absolute -top-10 -right-10 w-40 h-40 md:w-72 md:h-72 rounded-full bg-peach/40 animate-float" />
        <div className="absolute bottom-8 left-8 w-6 h-6 rounded-full bg-cocoa" />
        <div className="relative inline-block mb-3 animate-pop">
          <div className="w-24 h-24 rounded-full bg-white flex items-center justify-center shadow-lg border-4 border-white">
            <span className="text-4xl font-bold text-orange-700">{user.name.charAt(0).toUpperCase()}</span>
          </div>
          <button className="absolute bottom-0 right-0 w-7 h-7 bg-white rounded-full shadow flex items-center justify-center border border-gray-100">
            <FiCamera size={13} className="text-gray-500" />
          </button>
        </div>
        <h1 className="text-2xl text-cocoa">{user.name}</h1>
        <p className="text-cocoa/75 text-sm mt-0.5">{user.email}</p>
        {user.isLoyalty && (
          <span className="inline-block mt-1.5 bg-white/85 text-cocoa text-xs px-3 py-0.5 rounded-full">⭐ Loyalty Member</span>
        )}
      </div>
      <div className="-mt-10 overflow-hidden">
        <svg viewBox="0 0 390 40" className="w-full block" preserveAspectRatio="none" height="40">
          <path d="M0,0 C130,40 260,40 390,0 L390,40 L0,40 Z" fill="var(--color-gray-50)" />
        </svg>
      </div>
      <div className="px-4 -mt-2 max-w-lg md:max-w-2xl mx-auto pb-8">
        <ConfirmEmailNudge />
        <KindnessImpactCard />
        <InviteFriendsCard />
        <div className="bg-white rounded-2xl shadow-sm p-4 mb-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-bold text-gray-800 text-base">My Orders</h2>
            <button onClick={() => navigate('/orders')} className="text-orange-700 text-sm font-medium flex items-center gap-0.5">
              View All <FiChevronRight size={14} />
            </button>
          </div>
          <div className="grid grid-cols-3 md:grid-cols-6 gap-3">
            {orderShortcuts.map((s) => (
              <button
                key={s.label}
                onClick={() => navigate('/orders', { state: { filter: s.filter } })}
                className="group flex flex-col items-center gap-1.5 p-2 rounded-xl hover:bg-gray-50 transition-colors"
              >
                <div className={`w-12 h-12 rounded-2xl flex items-center justify-center transition-transform duration-300 group-hover:-translate-y-1 group-hover:rotate-3 ${s.color}`}>{s.icon}</div>
                <span className="text-xs text-gray-600 font-medium text-center leading-tight">{s.label}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="bg-white rounded-2xl shadow-sm overflow-hidden mb-4">
          {menu.map((m, i) => (
            <button
              key={m.label}
              onClick={m.action}
              className={`group w-full flex items-center gap-3 px-4 py-3.5 text-left hover:bg-gray-50 transition-colors ${
                i < menu.length - 1 ? 'border-b border-gray-50' : ''
              }`}
            >
              <span className="text-gray-400 group-hover:text-orange-700 transition-colors">{m.icon}</span>
              <span className="flex-1 text-gray-700 font-medium text-sm">{m.label}</span>
              <FiChevronRight size={16} className="text-gray-300 transition-transform group-hover:translate-x-1" />
            </button>
          ))}
        </div>
        {confirmLogout ? (
          <div className="bg-white rounded-2xl shadow-sm p-4 animate-fade-up">
            <p className="text-sm font-semibold text-gray-800 mb-1 text-center">Log out of your account?</p>
            <p className="text-xs text-gray-400 text-center mb-4">You'll need to login again to place orders.</p>
            <div className="flex gap-3">
              <button
                onClick={() => setConfirmLogout(false)}
                className="flex-1 border border-gray-200 text-gray-600 font-semibold py-2.5 rounded-xl text-sm"
              >
                Cancel
              </button>
              <button
                onClick={doLogout}
                className="flex-1 bg-red-500 hover:bg-red-600 text-white font-semibold py-2.5 rounded-xl text-sm transition-colors"
              >
                Yes, Logout
              </button>
            </div>
          </div>
        ) : (
          <button
            onClick={() => setConfirmLogout(true)}
            className="w-full flex items-center justify-center gap-2 py-3.5 rounded-2xl border border-red-200 text-red-500 font-semibold text-sm bg-white hover:bg-red-50 transition-colors"
          >
            <FiLogOut size={16} /> Logout
          </button>
        )}
      </div>
      <InstallPrompt open={showInstall} onClose={() => setShowInstall(false)} />
      {showShare && <ShareSheet share={{ ...WEBSITE_SHARE, url: pageUrl('/') }} onClose={() => setShowShare(false)} />}
    </div>
  )
}
