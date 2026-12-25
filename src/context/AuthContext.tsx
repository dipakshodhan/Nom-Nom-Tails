import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { ApiError, AuthApi, MeApi } from '../lib/api'
import type { User } from '../types'

const TOKEN_KEY = 'nom_nom_token'
/** What this device remembers about one person: gone with their sign-in, so the next person never sees it. */
const PERSONAL_KEYS = [TOKEN_KEY, 'nom_nom_addresses', 'nom_nom_location', 'nnt_last_pincode']
const forgetPerson = () => PERSONAL_KEYS.forEach((k) => localStorage.removeItem(k))
const authApi = new AuthApi()
const meApi = new MeApi()

interface AuthContextValue {
  user: User | null
  token: string | null
  isLoading: boolean
  login: (email: string, password: string) => Promise<User>
  register: (name: string, email: string, password: string, referralCode?: string) => Promise<User>
  /** Signs in (or signs up) with a Google ID token. isNew is true for a brand-new account. */
  loginWithGoogle: (credential: string, referralCode?: string) => Promise<{ user: User; isNew: boolean }>
  logout: () => void
  /** Keeps a new sign-in (after a password reset or change, which signs out other devices). */
  adoptSession: (token: string, user: User) => void
  refreshUser: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY))
  const [user, setUser] = useState<User | null>(null)
  const [isLoading, setIsLoading] = useState(!!localStorage.getItem(TOKEN_KEY))

  useEffect(() => {
    if (!token) return
    let retry: number | undefined
    // Signed in again or out meanwhile: the old session's answer no longer counts.
    const replaced = () => localStorage.getItem(TOKEN_KEY) !== token
    const load = () =>
      meApi
        .getMe(token)
        .then((u) => replaced() || setUser(u))
        .catch((e) => {
          if (replaced()) return
          // Only a refused token signs you out. Bad signal or a server restart just tries again.
          if (e instanceof ApiError && e.status === 401) {
            forgetPerson()
            setToken(null)
          } else retry = window.setTimeout(load, 5000)
        })
        .finally(() => setIsLoading(false))
    load()
    return () => clearTimeout(retry)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const login = useCallback(async (email: string, password: string) => {
    const res = await authApi.login({ email, password })
    localStorage.setItem(TOKEN_KEY, res.token)
    setToken(res.token)
    setUser(res.user)
    return res.user
  }, [])

  const register = useCallback(async (name: string, email: string, password: string, referralCode?: string) => {
    const res = await authApi.register({ name, email, password, ...(referralCode ? { referralCode } : {}) })
    localStorage.setItem(TOKEN_KEY, res.token)
    setToken(res.token)
    setUser(res.user)
    return res.user
  }, [])

  const loginWithGoogle = useCallback(async (credential: string, referralCode?: string) => {
    const res = await authApi.google({ credential, ...(referralCode ? { referralCode } : {}) })
    localStorage.setItem(TOKEN_KEY, res.token)
    setToken(res.token)
    setUser(res.user)
    return { user: res.user, isNew: res.isNew }
  }, [])

  const adoptSession = useCallback((next: string, nextUser: User) => {
    localStorage.setItem(TOKEN_KEY, next)
    setToken(next)
    setUser(nextUser)
  }, [])

  const logout = useCallback(() => {
    forgetPerson()
    setToken(null)
    setUser(null)
  }, [])

  const refreshUser = useCallback(async () => {
    if (token) setUser(await meApi.getMe(token))
  }, [token])

  const value = useMemo(
    () => ({ user, token, isLoading, login, register, loginWithGoogle, logout, adoptSession, refreshUser }),
    [user, token, isLoading, login, register, loginWithGoogle, logout, adoptSession, refreshUser],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
