import type { Address } from '../types'

const KEY = 'nom_nom_addresses'

export function loadAddresses(): Address[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return JSON.parse(raw)
  } catch {
    /* ignore */
  }
  return []
}

export function upsertStoredAddress(address: Address) {
  const list = loadAddresses()
  const idx = list.findIndex((a) => a.id === address.id)
  if (idx >= 0) list[idx] = address
  else list.push(address)
  localStorage.setItem(KEY, JSON.stringify(list))
}

export function removeStoredAddress(id: string) {
  localStorage.setItem(KEY, JSON.stringify(loadAddresses().filter((a) => a.id !== id)))
}

export function replaceStoredAddresses(list: Address[]) {
  localStorage.setItem(KEY, JSON.stringify(list))
}

export function formatAddress(a: Pick<Address, 'line1' | 'line2' | 'city' | 'state' | 'pin'>) {
  return [a.line1, a.line2, a.city, a.state, a.pin].filter(Boolean).join(', ')
}
