import { useEffect, useState } from 'react'
import { AuthApi } from './api'

/** Whether the API can email reset and confirm links (off until the owner sets up email on the server). */
let cached: { email: boolean } | null = null
let pending: Promise<{ email: boolean }> | null = null

export function useAuthConfig() {
  const [cfg, setCfg] = useState(cached)
  useEffect(() => {
    if (cached) return
    let alive = true
    pending ??= new AuthApi()
      .config()
      .then((c) => (cached = { email: !!c.email }))
      .catch(() => (cached = { email: false }))
    pending.then((c) => alive && setCfg(c))
    return () => {
      alive = false
    }
  }, [])
  return cfg
}
