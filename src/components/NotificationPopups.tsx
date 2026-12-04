import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FiBell, FiCheckCircle, FiPackage, FiTruck, FiX, FiXCircle } from 'react-icons/fi'
import { useAuth } from '../context/AuthContext'
import { NotificationsApi } from '../lib/api'
import { notificationPrefs, wantsPopup } from '../lib/notificationPrefs'
import type { AppNotification } from '../types'

const api = new NotificationsApi()
const POLL_MS = 30000
const SHOW_MS = 6500
const SEEN_KEY = 'nom_nom_seen_notifications'

function loadSeen(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) || '[]'))
  } catch {
    return new Set()
  }
}
function saveSeen(seen: Set<string>) {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...seen].slice(-200)))
  } catch {
    /* private mode: pop-ups may repeat after a reload, nothing worse */
  }
}

/** Where tapping a notification takes the customer. */
const target = (type: string) => (type.startsWith('ORDER_') ? '/orders' : type.startsWith('SUBSCRIPTION_') ? '/subscriptions' : '/notifications')

function Icon({ type }: { type: string }) {
  const [El, tone] =
    type === 'ORDER_DELIVERED' || type === 'ORDER_CONFIRMED' || type === 'SUBSCRIPTION_ACTIVE'
      ? [FiCheckCircle, 'bg-green-100 text-green-600']
      : type === 'ORDER_IN_DELIVERY'
        ? [FiTruck, 'bg-orange-100 text-orange-700']
        : type === 'ORDER_CANCELLED' || type === 'SUBSCRIPTION_CANCELLED'
          ? [FiXCircle, 'bg-red-100 text-red-500']
          : type.startsWith('ORDER_')
            ? [FiPackage, 'bg-orange-100 text-orange-700']
            : [FiBell, 'bg-orange-100 text-orange-700']
  return (
    <span className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${tone}`}>
      <El size={19} />
    </span>
  )
}

async function systemNotify(n: AppNotification) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return
  const opts: NotificationOptions = { body: n.body, icon: '/icon-192.png', badge: '/icon-192.png', tag: n.id, data: { url: target(n.type) } }
  try {
    const reg = await navigator.serviceWorker?.getRegistration()
    if (reg) await reg.showNotification(n.title, opts)
    else new Notification(n.title, opts)
  } catch {
    /* some browsers only allow notifications from the service worker */
  }
}

/**
 * Order and plan updates pop up in the app as soon as they happen (checked every 30 seconds while
 * the app is open), and as a phone notification when the app is in the background and alerts are on.
 */
export default function NotificationPopups() {
  const { token } = useAuth()
  const navigate = useNavigate()
  const [shown, setShown] = useState<(AppNotification & { leaving?: boolean })[]>([])
  const seen = useRef<Set<string> | null>(null)
  const first = useRef(true)

  const dismiss = useCallback((id: string) => {
    setShown((list) => list.map((n) => (n.id === id ? { ...n, leaving: true } : n)))
    setTimeout(() => setShown((list) => list.filter((n) => n.id !== id)), 280)
  }, [])

  useEffect(() => {
    if (!token) return
    seen.current ??= loadSeen()
    first.current = true
    let timer: ReturnType<typeof setTimeout>
    let stopped = false

    const check = async () => {
      try {
        const list = await api.list(token)
        if (stopped) return
        const known = seen.current!
        // On the first check, only very recent unread updates pop up, not the whole history.
        const fresh = list.filter(
          (n) => !n.isRead && !known.has(n.id) && (!first.current || Date.now() - new Date(n.createdAt).getTime() < 5 * 60000),
        )
        list.forEach((n) => known.add(n.id))
        saveSeen(known)
        const wasFirst = first.current
        first.current = false
        const prefs = notificationPrefs()
        // Newest first; on opening the app only the latest one pops up, so it never floods the screen.
        const wanted = fresh.filter((n) => wantsPopup(n.type, prefs)).slice(0, wasFirst ? 1 : 2)
        if (!wanted.length) return
        if (document.hidden) wanted.forEach(systemNotify)
        else {
          setShown((cur) => [...wanted, ...cur].slice(0, 2))
          wanted.forEach((n) => setTimeout(() => dismiss(n.id), SHOW_MS))
          navigator.vibrate?.(30)
        }
        window.dispatchEvent(new CustomEvent('nnt:notifications'))
      } catch {
        /* offline: try again later */
      }
    }
    const loop = () => {
      timer = setTimeout(async () => {
        await check()
        if (!stopped) loop()
      }, document.hidden ? POLL_MS * 3 : POLL_MS)
    }
    const onVisible = () => {
      if (!document.hidden) check()
    }
    check()
    loop()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      stopped = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [token, dismiss])

  if (!shown.length) return null
  return (
    <div
      className="fixed z-[60] left-3 right-3 top-[calc(env(safe-area-inset-top)+0.75rem)] md:left-auto md:right-6 md:top-6 md:w-96 flex flex-col gap-2 pointer-events-none"
      aria-live="polite"
    >
      {shown.map((n) => (
        <div
          key={n.id}
          role="status"
          className={`notif-pop pointer-events-auto relative overflow-hidden flex items-start gap-3 rounded-3xl border border-white/70 bg-white/85 backdrop-blur-xl backdrop-saturate-150 shadow-[0_18px_40px_-12px_rgba(59,42,34,0.35)] p-3.5 pr-10 ${
            n.leaving ? 'notif-pop-out' : ''
          }`}
        >
          <button
            className="flex items-start gap-3 text-left flex-1 min-w-0"
            onClick={() => {
              dismiss(n.id)
              navigate(target(n.type))
            }}
          >
            <Icon type={n.type} />
            <span className="min-w-0">
              <span className="block text-sm font-bold text-gray-900 leading-snug">{n.title}</span>
              <span className="block text-xs text-gray-600 mt-0.5 leading-relaxed line-clamp-3">{n.body}</span>
            </span>
          </button>
          <button
            onClick={() => dismiss(n.id)}
            className="absolute top-2.5 right-2.5 w-7 h-7 rounded-full flex items-center justify-center text-gray-400 hover:bg-gray-100 hover:text-gray-700 transition-colors"
            aria-label="Dismiss"
          >
            <FiX size={15} />
          </button>
          <span className="notif-pop-timer absolute bottom-0 left-0 h-0.5 bg-orange-400/70" style={{ animationDuration: `${SHOW_MS}ms` }} />
        </div>
      ))}
    </div>
  )
}
