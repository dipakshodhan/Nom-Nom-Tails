import { useEffect, useState } from 'react'
import { FiX } from 'react-icons/fi'
import { useCart } from '../context/CartContext'
import { usePwaInstall } from '../hooks/usePwaInstall'

const DISMISSED_KEY = 'install_banner_dismissed_at'
const VISITS_KEY = 'app_visits'
const SNOOZE_DAYS = 14

function read(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* private mode: the banner just shows again next time */
  }
}

/** Counts one visit per browser session. */
function countVisit() {
  try {
    if (sessionStorage.getItem(VISITS_KEY)) return Number(read(VISITS_KEY) ?? 1)
    sessionStorage.setItem(VISITS_KEY, '1')
  } catch {
    /* ignore */
  }
  const visits = Number(read(VISITS_KEY) ?? 0) + 1
  write(VISITS_KEY, String(visits))
  return visits
}

/**
 * "Add to home screen" prompt that offers itself, once someone is a returning visitor or has
 * something in their cart. Dismissing it hides it for two weeks. The install button stays.
 */
export default function InstallBanner({ onShowSteps, aboveCartBar }: { onShowSteps: () => void; aboveCartBar: boolean }) {
  const { canInstall, iosManual, install } = usePwaInstall()
  const { totalItems } = useCart()
  const [visits] = useState(countVisit)
  const [ready, setReady] = useState(false)
  const [hidden, setHidden] = useState(() => {
    const at = Number(read(DISMISSED_KEY) ?? 0)
    return Date.now() - at < SNOOZE_DAYS * 86400000
  })

  const engaged = visits >= 2 || totalItems > 0
  useEffect(() => {
    if (!canInstall || hidden || !engaged) return
    const t = setTimeout(() => setReady(true), 3000) // let the page settle first
    return () => clearTimeout(t)
  }, [canInstall, hidden, engaged])

  if (!canInstall || hidden || !ready) return null

  const dismiss = () => {
    write(DISMISSED_KEY, String(Date.now()))
    setHidden(true)
  }
  const go = async () => {
    if (iosManual) {
      onShowSteps()
      dismiss()
      return
    }
    await install()
    setHidden(true)
  }

  return (
    <div
      className="fixed left-3 right-3 z-40 md:left-auto md:right-6 md:w-80 md:!bottom-24 animate-fade-up"
      style={{ bottom: `calc(env(safe-area-inset-bottom) + ${aboveCartBar ? '8.75rem' : '4.25rem'})` }}
      role="dialog"
      aria-label="Install the Nom Nom Tails app"
    >
      <div className="flex items-center gap-3 bg-white rounded-2xl p-3 shadow-xl border border-orange-100">
        <img src={`${import.meta.env.BASE_URL}icon-192.png`} alt="" className="w-11 h-11 rounded-xl shadow-sm shrink-0" />
        <div className="flex-1 min-w-0">
          <p className="font-bold text-gray-800 text-sm leading-tight">Get the Nom Nom Tails app</p>
          <p className="text-[11px] text-gray-500 leading-snug">Reorder in a tap from your home screen. No app store needed.</p>
        </div>
        <button onClick={go} className="shrink-0 bg-cocoa hover:bg-cocoa-soft text-white text-xs font-bold px-3.5 py-2 rounded-full">
          {iosManual ? 'How?' : 'Install'}
        </button>
        <button onClick={dismiss} className="shrink-0 p-1 text-gray-300 hover:text-gray-500" aria-label="Not now">
          <FiX size={16} />
        </button>
      </div>
    </div>
  )
}
