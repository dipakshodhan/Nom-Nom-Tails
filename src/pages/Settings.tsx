import { useState } from 'react'
import { FiChevronRight, FiTrash2 } from 'react-icons/fi'
import PageHeader from '../components/PageHeader'
import Toggle from '../components/Toggle'

const APP_VERSION = '1.0.0'

export default function Settings() {
  const [analytics, setAnalytics] = useState(() => localStorage.getItem('nom_nom_analytics') !== 'false')
  const [confirmClear, setConfirmClear] = useState(false)

  const clearAppData = () => {
    // Keep the login token; wipe everything else.
    const keep = ['nom_nom_token']
    const saved: Record<string, string> = {}
    keep.forEach((k) => {
      const v = localStorage.getItem(k)
      if (v !== null) saved[k] = v
    })
    localStorage.clear()
    Object.entries(saved).forEach(([k, v]) => localStorage.setItem(k, v))
    setConfirmClear(false)
    window.location.reload()
  }

  const legal = [{ label: 'Privacy Policy' }, { label: 'Terms of Service' }, { label: 'Cookie Policy' }]

  return (
    <div className="min-h-screen bg-gray-50">
      <PageHeader title="Settings" eyebrow="Account" sub="Make the app work your way." />
      <div className="max-w-lg mx-auto px-4 py-6 flex flex-col gap-5">
        <div className="bg-white rounded-3xl ring-1 ring-orange-100 shadow-sm overflow-hidden">
          <p className="px-4 pt-4 pb-2 text-xs font-semibold text-gray-400 uppercase tracking-wide">Preferences</p>
          <div className="px-4 pb-4 flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold text-gray-800">Usage Analytics</p>
              <p className="text-xs text-gray-400 mt-0.5">Help us improve by sharing anonymous data</p>
            </div>
            <Toggle
              enabled={analytics}
              onChange={() => {
                const next = !analytics
                setAnalytics(next)
                localStorage.setItem('nom_nom_analytics', String(next))
              }}
            />
          </div>
        </div>
        <div className="bg-white rounded-3xl ring-1 ring-orange-100 shadow-sm overflow-hidden">
          <p className="px-4 pt-4 pb-2 text-xs font-semibold text-gray-400 uppercase tracking-wide">Legal</p>
          {legal.map((l, i) => (
            <button
              key={l.label}
              className={`w-full flex items-center justify-between px-4 py-3.5 text-left hover:bg-gray-50 transition-colors ${
                i < legal.length - 1 ? 'border-b border-gray-50' : ''
              }`}
            >
              <span className="text-sm font-medium text-gray-700">{l.label}</span>
              <FiChevronRight size={16} className="text-gray-300" />
            </button>
          ))}
        </div>
        <div className="bg-white rounded-3xl ring-1 ring-orange-100 shadow-sm overflow-hidden">
          <p className="px-4 pt-4 pb-2 text-xs font-semibold text-gray-400 uppercase tracking-wide">Data</p>
          <div className="px-4 pb-4">
            {confirmClear ? (
              <div>
                <p className="text-sm text-gray-700 font-medium mb-1">Are you sure?</p>
                <p className="text-xs text-gray-400 mb-3">
                  Clears saved addresses and settings. Your account and orders stay.
                </p>
                <div className="flex gap-3">
                  <button onClick={() => setConfirmClear(false)} className="flex-1 border border-gray-200 text-gray-600 font-semibold py-2 rounded-xl text-sm">
                    Cancel
                  </button>
                  <button
                    onClick={clearAppData}
                    className="flex-1 bg-red-500 hover:bg-red-600 text-white font-semibold py-2 rounded-xl text-sm transition-colors"
                  >
                    Clear
                  </button>
                </div>
              </div>
            ) : (
              <button onClick={() => setConfirmClear(true)} className="flex items-center gap-2 text-red-500 text-sm font-medium">
                <FiTrash2 size={15} />
                Clear App Data
              </button>
            )}
          </div>
        </div>
        <div className="bg-white rounded-3xl ring-1 ring-orange-100 shadow-sm px-4 py-4">
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3">About</p>
          <div className="flex justify-between text-sm">
            <span className="text-gray-500">App Version</span>
            <span className="text-gray-700 font-medium">{APP_VERSION}</span>
          </div>
          <div className="flex justify-between text-sm mt-2">
            <span className="text-gray-500">Made with</span>
            <span className="text-gray-700 font-medium">🐾 Nom Nom Tails</span>
          </div>
        </div>
      </div>
    </div>
  )
}
