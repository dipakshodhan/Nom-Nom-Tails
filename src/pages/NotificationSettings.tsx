import { useState } from 'react'
import PageHeader from '../components/PageHeader'
import Toggle from '../components/Toggle'
import { notificationPrefs, PREFS_KEY as KEY, type NotificationPrefs as Prefs } from '../lib/notificationPrefs'

const loadPrefs = notificationPrefs
const permission = () => ('Notification' in window ? Notification.permission : 'unsupported')

const OPTIONS: { key: keyof Prefs; label: string; description: string }[] = [
  { key: 'orderUpdates', label: 'Order Updates', description: 'Get notified when your order status changes' },
  { key: 'deliveryUpdates', label: 'Delivery Updates', description: 'Track your delivery in real time' },
  { key: 'promotions', label: 'Promotions & Offers', description: 'Discounts, deals, and special offers' },
  { key: 'newDishes', label: 'New Dishes', description: 'Be the first to know when new meals are added' },
]

export default function NotificationSettings() {
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs)
  const [alerts, setAlerts] = useState(permission)
  const askAlerts = async () => {
    try {
      await Notification.requestPermission()
    } catch {
      /* old browsers */
    }
    setAlerts(permission())
  }
  const toggle = (key: keyof Prefs) =>
    setPrefs((p) => {
      const next = { ...p, [key]: !p[key] }
      localStorage.setItem(KEY, JSON.stringify(next))
      return next
    })

  return (
    <div className="min-h-screen bg-gray-50">
      <PageHeader title="Notifications" eyebrow="Settings" sub="Choose what we ping you about." />
      <div className="max-w-lg mx-auto px-4 py-6">
        <div className="bg-white rounded-3xl ring-1 ring-orange-100 shadow-sm overflow-hidden">
          {OPTIONS.map((o, i) => (
            <div
              key={o.key}
              className={`flex items-center justify-between px-4 py-4 ${i < OPTIONS.length - 1 ? 'border-b border-gray-50' : ''}`}
            >
              <div className="flex-1 mr-4">
                <p className="text-sm font-semibold text-gray-800">{o.label}</p>
                <p className="text-xs text-gray-400 mt-0.5">{o.description}</p>
              </div>
              <Toggle enabled={prefs[o.key]} onChange={() => toggle(o.key)} />
            </div>
          ))}
        </div>
        {alerts !== 'unsupported' && (
          <div className="bg-white rounded-3xl ring-1 ring-orange-100 shadow-sm px-4 py-4 mt-4 flex items-center justify-between gap-4">
            <div className="flex-1">
              <p className="text-sm font-semibold text-gray-800">Phone alerts</p>
              <p className="text-xs text-gray-400 mt-0.5">
                {alerts === 'granted'
                  ? 'On. Updates show on your phone even when the app is in the background.'
                  : alerts === 'denied'
                    ? 'Blocked. Allow notifications for this site in your browser settings to turn them on.'
                    : 'Get order updates on your phone even when the app is in the background.'}
              </p>
            </div>
            {alerts === 'default' && (
              <button onClick={askAlerts} className="shrink-0 bg-cocoa text-white text-sm font-bold px-4 py-2 rounded-xl active:scale-95 transition-transform">
                Turn on
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
