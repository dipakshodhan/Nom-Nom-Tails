import { useEffect, useState } from 'react'
import { FiAlertCircle, FiBell, FiPackage } from 'react-icons/fi'
import PageHeader from '../components/PageHeader'
import { useAuth } from '../context/AuthContext'
import { NotificationsApi } from '../lib/api'
import type { AppNotification } from '../types'

const notificationsApi = new NotificationsApi()

function timeAgo(iso: string) {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (mins < 1) return 'Just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  return hours < 24 ? `${hours}h ago` : `${Math.floor(hours / 24)}d ago`
}

function NotificationIcon({ type }: { type: string }) {
  if (type === 'ORDER_DELIVERED') {
    return (
      <div className="w-10 h-10 rounded-full bg-green-100 flex items-center justify-center shrink-0">
        <FiPackage size={18} className="text-green-600" />
      </div>
    )
  }
  if (type === 'ORDER_FAILED') {
    return (
      <div className="w-10 h-10 rounded-full bg-red-100 flex items-center justify-center shrink-0">
        <FiAlertCircle size={18} className="text-red-500" />
      </div>
    )
  }
  return (
    <div className="w-10 h-10 rounded-full bg-orange-100 flex items-center justify-center shrink-0">
      <FiBell size={18} className="text-orange-700" />
    </div>
  )
}

export default function Notifications() {
  const { token } = useAuth()
  const [items, setItems] = useState<AppNotification[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!token) return
    const load = () => {
      notificationsApi
        .list(token)
        .then(setItems)
        .catch(() => {})
        .finally(() => setLoading(false))
      notificationsApi.markAllRead(token).catch(() => {})
    }
    load()
    // A new update popped up while this page is open: show it in the list too.
    window.addEventListener('nnt:notifications', load)
    return () => window.removeEventListener('nnt:notifications', load)
  }, [token])

  return (
    <div className="min-h-screen bg-gray-50">
      <PageHeader title="Notifications" right={null} />
      <div className="max-w-lg md:max-w-2xl mx-auto px-4 py-4">
        {loading ? (
          <div className="flex items-center justify-center py-20">
            <div className="w-8 h-8 border-2 border-orange-400 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center py-24 text-center">
            <div className="w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center mb-4">
              <FiBell size={28} className="text-gray-300" />
            </div>
            <p className="text-gray-500 font-medium">No notifications yet</p>
            <p className="text-gray-400 text-sm mt-1">We'll let you know when your order is delivered</p>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {items.map((n) => (
              <div
                key={n.id}
                className={`animate-fade-up flex items-start gap-3 bg-white rounded-2xl px-4 py-3.5 shadow-sm border ${
                  n.isRead ? 'border-gray-50' : 'border-orange-100'
                }`}
              >
                <NotificationIcon type={n.type} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <p className={`text-sm font-semibold ${n.isRead ? 'text-gray-700' : 'text-gray-900'}`}>{n.title}</p>
                    <span className="text-xs text-gray-400 shrink-0 mt-0.5">{timeAgo(n.createdAt)}</span>
                  </div>
                  <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">{n.body}</p>
                </div>
                {!n.isRead && <div className="w-2 h-2 rounded-full bg-orange-500 shrink-0 mt-1.5" />}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
