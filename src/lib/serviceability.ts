import { useEffect, useState } from 'react'
import { ServiceabilityApi } from './api'
import type { PincodeCheck } from '../types'

const api = new ServiceabilityApi()

/** WhatsApp number for delivery enquiries, with country code and no "+". Set VITE_WHATSAPP_NUMBER to change it. */
export const WHATSAPP_NUMBER: string = (import.meta.env.VITE_WHATSAPP_NUMBER || '919916869595').replace(/\D/g, '')

export const PINCODE_RE = /^[1-9]\d{5}$/

/** Keeps only digits, at most 6, for pincode inputs. */
export const cleanPincode = (value: string) => value.replace(/\D/g, '').slice(0, 6)

export function whatsappEnquiryUrl(pincode: string) {
  const text = `Hi, I would like to enquire about delivery availability for pincode ${pincode}.`
  return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`
}

// Results are cached for the session so switching addresses back and forth doesn't refetch.
const cache = new Map<string, Promise<PincodeCheck>>()

export function checkPincode(pincode: string): Promise<PincodeCheck> {
  let p = cache.get(pincode)
  if (!p) {
    p = api.check(pincode)
    // Don't cache failures (network, server down), so the next try asks again.
    p.catch(() => cache.delete(pincode))
    cache.set(pincode, p)
  }
  return p
}

export type PincodeState =
  | { status: 'idle' }
  | { status: 'invalid'; pincode: string }
  | { status: 'checking'; pincode: string }
  | { status: 'serviceable'; pincode: string; areaName: string; localities: string[] }
  | { status: 'unserviceable'; pincode: string }
  | { status: 'error'; pincode: string; retry: () => void }

/**
 * Checks a pincode against the delivery area as soon as it has 6 digits.
 * Empty or partial input is 'idle'; 6 digits that can't be an Indian pincode is 'invalid'.
 */
export function usePincodeCheck(raw: string | null | undefined): PincodeState {
  const pincode = String(raw ?? '').trim()
  const [result, setResult] = useState<{ pincode: string; state: PincodeState } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const ready = PINCODE_RE.test(pincode)

  useEffect(() => {
    if (!ready) return
    let alive = true
    checkPincode(pincode).then(
      (r) => {
        if (!alive) return
        setResult({
          pincode,
          state: r.serviceable
            ? { status: 'serviceable', pincode, areaName: r.area_name ?? '', localities: r.localities ?? [] }
            : { status: 'unserviceable', pincode },
        })
      },
      () => {
        if (!alive) return
        const retry = () => {
          setResult(null)
          setAttempt((n) => n + 1)
        }
        setResult({ pincode, state: { status: 'error', pincode, retry } })
      },
    )
    return () => {
      alive = false
    }
  }, [pincode, ready, attempt])

  if (!pincode || (pincode.length < 6 && /^\d*$/.test(pincode))) return { status: 'idle' }
  if (!ready) return { status: 'invalid', pincode }
  if (result?.pincode === pincode) return result.state
  return { status: 'checking', pincode }
}

const LAST_PIN_KEY = 'nnt_last_pincode'

/** The pincode a customer last checked, so the cart and home page can remember it. */
export function rememberedPincode() {
  try {
    return localStorage.getItem(LAST_PIN_KEY) ?? ''
  } catch {
    return ''
  }
}

export function rememberPincode(pincode: string) {
  try {
    localStorage.setItem(LAST_PIN_KEY, pincode)
  } catch {
    /* private mode */
  }
}
