import { useState } from 'react'
import PageHeader from '../components/PageHeader'
import Toggle from '../components/Toggle'

const KEY = 'nom_nom_notifications'

type Prefs = { orderUpdates: boolean; deliveryUpdates: boolean; promotions: boolean; newDishes: boolean }

function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return JSON.parse(raw)
  } catch {
    /* ignore */
  }
  return { orderUpdates: true, deliveryUpdates: true, promotions: false, newDishes: true }
}

const OPTIONS: { key: keyof Prefs; label: string; description: string }[] = [
  { key: 'orderUpdates', label: 'Order Updates', description: 'Get notified when your order status changes' },
  { key: 'deliveryUpdates', label: 'Delivery Updates', description: 'Track your delivery in real time' },
  { key: 'promotions', label: 'Promotions & Offers', description: 'Discounts, deals, and special offers' },
  { key: 'newDishes', label: 'New Dishes', description: 'Be the first to know when new meals are added' },
]

export default function NotificationSettings() {
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs)
  const toggle = (key: keyof Prefs) =>
    setPrefs((p) => {
      const next = { ...p, [key]: !p[key] }
      localStorage.setItem(KEY, JSON.stringify(next))
      return next
    })

  return (
    <div className="min-h-screen bg-gray-50">
      <PageHeader title="Notifications" />
      <div className="max-w-lg mx-auto px-4 py-6">
        <div className="bg-white rounded-2xl shadow-sm overflow-hidden">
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
      </div>
    </div>
  )
}
