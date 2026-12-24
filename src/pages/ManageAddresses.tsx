import { useState, type ChangeEvent, type ReactNode } from 'react'
import { FiBriefcase, FiCheck, FiEdit2, FiHome, FiLoader, FiMapPin, FiNavigation, FiPlus, FiTrash2 } from 'react-icons/fi'
import AddressField, { emptyAddress, validateAddress } from '../components/AddressField'
import PageHeader from '../components/PageHeader'
import PinLocation, { hasPin } from '../components/PinLocation'
import Spinner from '../components/Spinner'
import { cleanPincode } from '../lib/serviceability'
import { useAddresses } from '../hooks/useAddresses'
import { formatAddress } from '../lib/addressStore'
import { reverseGeocodeAddress } from '../lib/geocode'
import type { Address, AddressInput, AddressType } from '../types'

const ADDRESS_TYPES: Record<AddressType, { label: string; icon: ReactNode }> = {
  HOME: { label: 'Home', icon: <FiHome size={13} /> },
  WORK: { label: 'Work', icon: <FiBriefcase size={13} /> },
  OTHER: { label: 'Other', icon: <FiMapPin size={13} /> },
}

export default function ManageAddresses() {
  const { addresses, loading, addAddress, editAddress, removeAddress } = useAddresses()
  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<AddressInput>(emptyAddress)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [savedId, setSavedId] = useState<string | null>(null)
  const [locating, setLocating] = useState(false)

  const setField = (key: keyof AddressInput) => (e: ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }))

  const save = async () => {
    const errs = validateAddress(form)
    setErrors(errs)
    if (Object.keys(errs).length > 0) return
    setSaving(true)
    try {
      const saved = editingId ? await editAddress(editingId, form) : await addAddress(form)
      setSavedId(saved.id)
      setTimeout(() => {
        setSavedId(null)
        setFormOpen(false)
        setEditingId(null)
        setForm(emptyAddress())
      }, 900)
    } catch {
      setErrors({ fullName: 'Failed to save. Please try again.' })
    } finally {
      setSaving(false)
    }
  }

  const useGps = () => {
    if (!('geolocation' in navigator)) return
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude } = pos.coords
        try {
          const g = await reverseGeocodeAddress(latitude, longitude)
          // The customer asked for their current location, so GPS values replace the address
          // fields; anything GPS can't tell us is left as the customer typed it.
          setForm((f) => ({
            ...f,
            lat: latitude,
            lng: longitude,
            line1: g.line1 || f.line1,
            line2: g.line2 || f.line2,
            city: g.city || f.city,
            state: g.state || f.state,
            pin: g.pin || f.pin,
          }))
        } catch {
          setForm((f) => ({ ...f, lat: latitude, lng: longitude }))
        }
        setLocating(false)
      },
      () => setLocating(false),
      { enableHighAccuracy: true, timeout: 8000 },
    )
  }

  const startEdit = (a: Address) => {
    setEditingId(a.id)
    setForm({
      type: a.type,
      fullName: a.fullName,
      phone: a.phone,
      line1: a.line1,
      line2: a.line2 ?? '',
      city: a.city,
      state: a.state,
      pin: a.pin,
      lat: a.lat ?? null,
      lng: a.lng ?? null,
    })
    setErrors({})
    setSavedId(null)
    setFormOpen(true)
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <PageHeader title="My addresses" eyebrow="Delivery" sub="Where we bring the bowls." />
      <div className="max-w-lg mx-auto px-4 py-5 flex flex-col gap-3">
        {loading ? (
          <Spinner fullPage />
        ) : (
          <>
            {addresses.map((a) => {
              const type = ADDRESS_TYPES[a.type]
              return (
                <div key={a.id} className="bg-white rounded-3xl ring-1 ring-orange-100 shadow-sm p-4">
                  <div className="flex items-start justify-between mb-2">
                    <span className="flex items-center gap-1.5 text-xs font-bold text-orange-700 bg-orange-50 border border-orange-100 px-2 py-0.5 rounded-full">
                      {type.icon} {type.label}
                    </span>
                    <div className="flex items-center gap-3">
                      <button onClick={() => startEdit(a)} className="flex items-center gap-1 -my-2 py-2 px-1 text-xs text-blue-500 font-medium hover:underline">
                        <FiEdit2 size={11} /> Edit
                      </button>
                      <button onClick={() => removeAddress(a.id)} aria-label="Remove address" className="p-2.5 -m-2.5 text-gray-400 hover:text-red-400 transition-colors">
                        <FiTrash2 size={14} />
                      </button>
                    </div>
                  </div>
                  <p className="text-sm font-bold text-gray-800">{a.fullName}</p>
                  <p className="text-xs text-gray-500 mt-0.5">{a.phone}</p>
                  <p className="text-xs text-gray-500 mt-1 leading-relaxed">{formatAddress(a)}</p>
                  {hasPin(a) ? (
                    <p className="mt-2 flex items-center gap-1 text-xs font-semibold text-green-700"><FiCheck size={12} /> Exact location pinned</p>
                  ) : (
                    <div className="mt-3"><PinLocation address={a} compact onPin={(id, lat, lng) => editAddress(id, { lat, lng })} /></div>
                  )}
                </div>
              )
            })}
            {!formOpen && (
              <button
                onClick={() => {
                  setEditingId(null)
                  setForm(emptyAddress())
                  setErrors({})
                  setSavedId(null)
                  setFormOpen(true)
                }}
                className="flex items-center gap-2 w-full bg-white rounded-3xl ring-1 ring-orange-100 shadow-sm px-4 py-4 text-orange-700 font-semibold text-sm border-2 border-dashed border-orange-200 hover:border-orange-400 transition-colors"
              >
                <FiPlus size={18} /> Add New Address
              </button>
            )}
            {formOpen && (
              <div className="bg-white rounded-3xl ring-1 ring-orange-100 shadow-sm p-4">
                <h3 className="text-sm font-bold text-gray-800 mb-4">{editingId ? 'Edit address' : 'Add new address'}</h3>
                <div className="flex gap-2 mb-4">
                  {(Object.keys(ADDRESS_TYPES) as AddressType[]).map((t) => (
                    <button
                      key={t}
                      onClick={() => setForm((f) => ({ ...f, type: t }))}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                        form.type === t ? 'bg-orange-500 text-cocoa border-orange-500' : 'text-gray-500 border-gray-200 hover:border-orange-300'
                      }`}
                    >
                      {ADDRESS_TYPES[t].icon} {ADDRESS_TYPES[t].label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={useGps}
                  disabled={locating}
                  className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl border border-orange-200 bg-orange-50 text-orange-700 text-xs font-semibold mb-1 disabled:opacity-60"
                >
                  {locating ? <FiLoader size={13} className="animate-spin" /> : <FiNavigation size={13} />}
                  {locating ? 'Detecting…' : 'Use current GPS location'}
                  {form.lat && <span className="ml-auto text-green-600 font-normal">✓ Located</span>}
                </button>
                <div className="flex flex-col gap-3">
                  <div className="grid grid-cols-2 gap-3">
                    <AddressField label="Full Name" value={form.fullName} onChange={setField('fullName')} placeholder="Name" error={errors.fullName} />
                    <AddressField label="Phone Number" value={form.phone} onChange={setField('phone')} placeholder="Phone" type="tel" error={errors.phone} />
                  </div>
                  <AddressField label="Address Line 1" value={form.line1} onChange={setField('line1')} placeholder="House no, Street, Area" error={errors.line1} />
                  <AddressField label="Address Line 2 (optional)" value={form.line2} onChange={setField('line2')} placeholder="Landmark" />
                  <div className="grid grid-cols-3 gap-3">
                    <AddressField label="City" value={form.city} onChange={setField('city')} placeholder="City" error={errors.city} />
                    <AddressField label="State" value={form.state} onChange={setField('state')} placeholder="State" error={errors.state} />
                    <AddressField label="PIN Code" value={form.pin} onChange={(e) => setForm((f) => ({ ...f, pin: cleanPincode(e.target.value) }))} placeholder="560092" inputMode="numeric" maxLength={6} autoComplete="postal-code" error={errors.pin} />
                  </div>
                </div>
                <div className="flex gap-3 mt-4">
                  <button
                    onClick={() => {
                      setFormOpen(false)
                      setEditingId(null)
                    }}
                    className="flex-1 border border-gray-200 text-gray-600 font-semibold py-2.5 rounded-xl text-sm"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={save}
                    disabled={saving || !!savedId}
                    className="flex-1 flex items-center justify-center gap-1.5 bg-cocoa hover:bg-cocoa-soft disabled:opacity-70 text-white font-semibold py-2.5 rounded-xl text-sm transition-colors"
                  >
                    {savedId ? (
                      <>
                        <FiCheck size={14} /> Saved
                      </>
                    ) : saving ? (
                      'Saving…'
                    ) : (
                      'Save address'
                    )}
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
