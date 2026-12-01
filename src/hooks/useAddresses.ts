import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { AddressesApi } from '../lib/api'
import { loadAddresses, removeStoredAddress, replaceStoredAddresses, upsertStoredAddress } from '../lib/addressStore'
import type { Address, AddressInput } from '../types'

const addressesApi = new AddressesApi()

/** Addresses live on the server for signed-in users and in localStorage for guests. */
export function useAddresses() {
  const { token } = useAuth()
  const [addresses, setAddresses] = useState<Address[]>([])
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    if (token) {
      try {
        const list = await addressesApi.list(token)
        replaceStoredAddresses(list)
        setAddresses(list)
      } catch {
        setAddresses(loadAddresses())
      }
    } else {
      setAddresses(loadAddresses())
    }
    setLoading(false)
  }, [token])

  useEffect(() => {
    refresh()
  }, [refresh])

  const addAddress = useCallback(
    async (input: AddressInput) => {
      if (token) {
        const created = await addressesApi.create(token, input)
        upsertStoredAddress(created)
        setAddresses(loadAddresses())
        return created
      }
      const created: Address = { id: crypto.randomUUID(), ...input }
      upsertStoredAddress(created)
      setAddresses(loadAddresses())
      return created
    },
    [token],
  )

  const editAddress = useCallback(
    async (id: string, input: Partial<AddressInput>) => {
      if (token) {
        const updated = await addressesApi.update(token, id, input)
        upsertStoredAddress(updated)
        setAddresses(loadAddresses())
        return updated
      }
      const existing = loadAddresses().find((a) => a.id === id)
      if (!existing) throw new Error('Address not found')
      const updated = { ...existing, ...input }
      upsertStoredAddress(updated)
      setAddresses(loadAddresses())
      return updated
    },
    [token],
  )

  const removeAddress = useCallback(
    async (id: string) => {
      if (token) await addressesApi.remove(token, id)
      removeStoredAddress(id)
      setAddresses(loadAddresses())
    },
    [token],
  )

  return { addresses, loading, addAddress, editAddress, removeAddress }
}
