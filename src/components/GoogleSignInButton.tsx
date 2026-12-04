import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { AuthApi } from '../lib/api'

/**
 * "Continue with Google" for the login and sign-up pages. It shows nothing until the API says
 * Google sign-in is set up (the owner adds a Google client ID on the server), so it is safe to ship
 * before that. Uses Google Identity Services: Google's own button hands us a signed ID token,
 * which the API checks before signing the customer in.
 */

interface GoogleId {
  initialize(opts: { client_id: string; callback: (r: { credential?: string }) => void; ux_mode?: 'popup'; auto_select?: boolean; context?: string }): void
  renderButton(el: HTMLElement, opts: Record<string, unknown>): void
}
declare global {
  interface Window {
    google?: { accounts?: { id?: GoogleId } }
  }
}

const SCRIPT_SRC = 'https://accounts.google.com/gsi/client'
let configPromise: Promise<string | null> | null = null
let scriptPromise: Promise<void> | null = null

/** The client ID when Google sign-in is on, else null. Asked once per page load. */
function googleClientId() {
  configPromise ??= new AuthApi()
    .googleConfig()
    .then((c) => (c.enabled && c.clientId ? c.clientId : null))
    .catch(() => {
      configPromise = null
      return null
    })
  return configPromise
}

function loadScript() {
  scriptPromise ??= new Promise<void>((resolve, reject) => {
    if (window.google?.accounts?.id) return resolve()
    const s = document.createElement('script')
    s.src = SCRIPT_SRC
    s.async = true
    s.defer = true
    s.onload = () => resolve()
    s.onerror = () => {
      scriptPromise = null
      reject(new Error('Could not load Google sign-in'))
    }
    document.head.appendChild(s)
  })
  return scriptPromise
}

export default function GoogleSignInButton({
  from,
  mode,
  referralCode,
  onError,
}: {
  /** Where to go after signing in. */
  from: string
  mode: 'signin' | 'signup'
  /** A friend's invite code, used only when this creates a new account. */
  referralCode?: string
  onError: (message: string) => void
}) {
  const { loginWithGoogle } = useAuth()
  const navigate = useNavigate()
  const box = useRef<HTMLDivElement>(null)
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  // The callback is set once on Google's side; keep the latest props in a ref.
  const latest = useRef({ from, referralCode, onError })
  latest.current = { from, referralCode, onError }

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const clientId = await googleClientId()
      if (!clientId || cancelled) return
      try {
        await loadScript()
      } catch {
        return
      }
      const gid = window.google?.accounts?.id
      if (!gid || cancelled || !box.current) return
      gid.initialize({
        client_id: clientId,
        ux_mode: 'popup',
        context: mode === 'signup' ? 'signup' : 'signin',
        callback: async ({ credential }) => {
          if (!credential) return
          const { from: to, referralCode: code, onError: fail } = latest.current
          setBusy(true)
          try {
            const { isNew } = await loginWithGoogle(credential, code)
            if (isNew) {
              try {
                sessionStorage.removeItem('nnt_invite')
              } catch {
                /* storage blocked */
              }
              // Same welcome as the sign-up form: ask about their dog first (they can skip).
              navigate('/pets/new', { replace: true, state: { onboarding: true, from: to } })
            } else {
              navigate(to, { replace: true })
            }
          } catch (err) {
            fail(err instanceof Error ? err.message : 'Google sign-in failed')
          } finally {
            setBusy(false)
          }
        },
      })
      gid.renderButton(box.current, {
        type: 'standard',
        theme: 'outline',
        size: 'large',
        shape: 'pill',
        text: mode === 'signup' ? 'signup_with' : 'continue_with',
        logo_alignment: 'center',
        // Hidden until now, so measure the form it sits in. Google allows 200–400 px.
        width: Math.max(200, Math.min(box.current.closest('form')?.offsetWidth || 320, 400)),
      })
      setReady(true)
    })()
    return () => {
      cancelled = true
    }
  }, [mode, loginWithGoogle, navigate])

  return (
    <div className={ready ? 'flex flex-col gap-4' : 'hidden'}>
      <div className="flex items-center gap-3 text-xs text-gray-400">
        <span className="h-px flex-1 bg-gray-200" />
        or
        <span className="h-px flex-1 bg-gray-200" />
      </div>
      <div className="relative flex justify-center">
        <div ref={box} className="w-full flex justify-center min-h-[44px]" />
        {busy && (
          <div className="absolute inset-0 flex items-center justify-center bg-white/70 rounded-full">
            <span className="loading loading-spinner loading-sm" />
          </div>
        )}
      </div>
    </div>
  )
}
