import { useEffect, useState } from 'react'
import { BusinessApi, type BusinessDetails } from './api'

/** Known facts, used until the API answers (or if an older API build has no /api/business). */
export const BUSINESS_FALLBACK: BusinessDetails = {
  businessName: 'Nom Nom Tails Care Collective',
  legalName: '',
  gstin: '',
  address: '',
  state: 'Karnataka',
  phone: '+91 99168 69595',
  email: '',
  website: 'https://nomnomtails.in',
  grievanceOfficer: '',
  supportHours: '',
}

/** WhatsApp chat link for a phone number (10-digit Indian numbers get the 91 country code). */
export function whatsappUrl(phone: string) {
  const digits = phone.replace(/\D/g, '').replace(/^0+/, '')
  return `https://wa.me/${digits.length === 10 ? `91${digits}` : digits || '919916869595'}`
}

let cached: BusinessDetails | null = null
let pending: Promise<BusinessDetails> | null = null

function load() {
  pending ??= new BusinessApi()
    .get()
    .then((b) => ({ ...BUSINESS_FALLBACK, ...Object.fromEntries(Object.entries(b).filter(([, v]) => typeof v === 'string' && v.trim())) }))
    .catch(() => BUSINESS_FALLBACK)
    .then((b) => (cached = b))
  return pending
}

/** Business name, address, GSTIN and contact details (admin: Invoice settings). */
export function useBusiness(): BusinessDetails {
  const [b, setB] = useState<BusinessDetails>(cached ?? BUSINESS_FALLBACK)
  useEffect(() => {
    let alive = true
    load().then((v) => alive && setB(v))
    return () => {
      alive = false
    }
  }, [])
  return b
}

/** The name to use in legal text: the registered name when set, else the business name. */
export const legalName = (b: BusinessDetails) => b.legalName || b.businessName

/** "GST included" only when the business is GST registered (invoices then split GST out). */
export const taxNote = (b: BusinessDetails) => (b.gstin ? 'GST included' : 'all taxes included')
