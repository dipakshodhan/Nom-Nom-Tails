import ConfirmEmailNudge from '../components/ConfirmEmailNudge'
import { ShareSheet } from '../components/ShareButton'
import { pageUrl, WEBSITE_SHARE } from '../lib/share'
import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  FiBell,
  FiCalendar,
  FiChevronRight,
  FiClock,
  FiDownload,
  FiHeadphones,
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
import PageHero from '../components/PageHero'
import InstallPrompt from '../components/InstallPrompt'
import InviteFriendsCard from '../components/InviteFriendsCard'
import KindnessImpactCard from '../components/KindnessImpactCard'
import { GiSittingDog } from 'react-icons/gi'
import { useAuth } from '../context/AuthContext'
import { usePwaInstall } from '../hooks/usePwaInstall'
import EmptyArt from '../components/EmptyArt'

const GUEST_PERKS: { icon: ReactNode; label: string }[] = [
  { icon: <FiTruck size={18} />, label: 'Track every order' },
  { icon: <FiCalendar size={18} />, label: 'Pause or skip meal plans' },
  { icon: <GiSittingDog size={18} />, label: "Meals sized to your furbaby" },
]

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
        <p className="text-gray-400 text-sm mb-8">Log in to order faster and track every bowl.</p>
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
        {/* What an account gives you. Policy links live in the footer on every page. */}
        <ul className="mt-8 w-full max-w-xs grid gap-2 text-left">
          {GUEST_PERKS.map((p) => (
            <li key={p.label} className="flex items-center gap-3 bg-white rounded-2xl ring-1 ring-orange-100 px-3 py-2.5 shadow-sm">
              <span className="w-9 h-9 rounded-xl bg-orange-50 text-orange-700 flex items-center justify-center shrink-0">{p.icon}</span>
              <span className="text-sm font-semibold text-cocoa">{p.label}</span>
            </li>
          ))}
        </ul>
      </div>
    )
  }

  const doLogout = () => {
    logout()
    navigate('/')
  }

  // Wishlist used to sit here but there is no wishlist, and Support opened the orders list; Support now goes to Contact.
  const orderShortcuts: { label: string; icon: ReactNode; go: () => void }[] = [
    { label: 'Pending', icon: <FiClock size={20} />, go: () => navigate('/orders', { state: { filter: 'PENDING' } }) },
    { label: 'Processing', icon: <FiRefreshCw size={20} />, go: () => navigate('/orders', { state: { filter: 'CONFIRMED' } }) },
    { label: 'Delivered', icon: <FiTruck size={20} />, go: () => navigate('/orders', { state: { filter: 'DELIVERED' } }) },
    { label: 'Cancelled', icon: <FiXCircle size={20} />, go: () => navigate('/orders', { state: { filter: 'CANCELLED' } }) },
    { label: 'Support', icon: <FiHeadphones size={20} />, go: () => navigate('/contact') },
  ]

  const menu: { icon: ReactNode; label: string; action: () => void }[] = [
    { icon: <GiSittingDog size={18} />, label: 'My pets', action: () => navigate('/pets') },
    { icon: <FiCalendar size={18} />, label: 'My meal plans', action: () => navigate('/subscriptions') },
    { icon: <FiUser size={18} />, label: 'Edit profile', action: () => navigate('/profile/edit') },
    { icon: <FiMapPin size={18} />, label: 'My addresses', action: () => navigate('/profile/address') },
    { icon: <FiBell size={18} />, label: 'Notifications', action: () => navigate('/profile/notifications') },
    { icon: <FiSettings size={18} />, label: 'Settings', action: () => navigate('/profile/settings') },
    ...(canInstall ? [{ icon: <FiDownload size={18} />, label: 'Install app', action: () => setShowInstall(true) }] : []),
    { icon: <FiShare2 size={18} />, label: 'Share Nom Nom Tails', action: () => setShowShare(true) },
    { icon: <FiPhone size={18} />, label: 'Contact us', action: () => navigate('/contact') },
    { icon: <FiFileText size={18} />, label: 'Policies & Terms', action: () => navigate('/policies') },
  ]

  return (
    <div className="min-h-screen bg-gray-50">
      <PageHero
        className="md:max-w-2xl md:pt-8"
        eyebrow={user.isLoyalty ? '⭐ Loyalty member' : 'My account'}
        title={
          <span className="flex items-center gap-3">
            <span className="shrink-0 w-12 h-12 md:w-14 md:h-14 rounded-2xl bg-orange-500 text-cocoa text-2xl font-black flex items-center justify-center shadow-md shadow-orange-500/30 animate-pop">
              {user.name.charAt(0).toUpperCase()}
            </span>
            <span className="min-w-0 truncate">{user.name.split(' ')[0]}</span>
          </span>
        }
        sub={<span className="block truncate">{user.email}</span>}
      />
      <div className="px-4 pt-4 max-w-lg md:max-w-2xl mx-auto pb-8">
        <ConfirmEmailNudge />
        <KindnessImpactCard />
        <InviteFriendsCard />
        <div className="bg-white rounded-3xl ring-1 ring-orange-100 shadow-sm p-4 mb-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display font-extrabold text-cocoa text-lg">My orders</h2>
            <button onClick={() => navigate('/orders')} className="text-orange-700 text-sm font-medium flex items-center gap-0.5">
              View All <FiChevronRight size={14} />
            </button>
          </div>
          <div className="grid grid-cols-5 gap-1">
            {orderShortcuts.map((s) => (
              <button
                key={s.label}
                onClick={s.go}
                className="group flex flex-col items-center gap-1.5 py-1 rounded-xl hover:bg-orange-50 transition-colors"
              >
                <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-orange-400 to-orange-500 text-white flex items-center justify-center shadow-md shadow-orange-200 transition-transform duration-500 ease-[var(--ease-spring)] group-hover:-rotate-6 group-hover:scale-105">{s.icon}</div>
                <span className="text-[11px] text-cocoa font-bold text-center leading-tight">{s.label}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="bg-white rounded-3xl ring-1 ring-orange-100 shadow-sm overflow-hidden mb-4">
          {menu.map((m, i) => (
            <button
              key={m.label}
              onClick={m.action}
              className={`group w-full flex items-center gap-3 px-4 py-3.5 text-left hover:bg-gray-50 transition-colors ${
                i < menu.length - 1 ? 'border-b border-orange-50' : ''
              }`}
            >
              <span className="w-9 h-9 rounded-xl bg-orange-50 text-orange-700 flex items-center justify-center transition-transform duration-500 ease-[var(--ease-spring)] group-hover:-rotate-6 group-hover:bg-orange-100">{m.icon}</span>
              <span className="flex-1 text-cocoa font-semibold text-sm">{m.label}</span>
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
                Yes, log out
              </button>
            </div>
          </div>
        ) : (
          <button
            onClick={() => setConfirmLogout(true)}
            className="w-full flex items-center justify-center gap-2 py-3.5 rounded-2xl border border-red-200 text-red-500 font-semibold text-sm bg-white hover:bg-red-50 transition-colors"
          >
            <FiLogOut size={16} /> Log out
          </button>
        )}
      </div>
      <InstallPrompt open={showInstall} onClose={() => setShowInstall(false)} />
      {showShare && <ShareSheet share={{ ...WEBSITE_SHARE, url: pageUrl('/') }} onClose={() => setShowShare(false)} />}
    </div>
  )
}
