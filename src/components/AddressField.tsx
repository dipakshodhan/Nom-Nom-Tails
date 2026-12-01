import type { ChangeEvent } from 'react'

interface Props {
  label: string
  value: string
  onChange: (e: ChangeEvent<HTMLInputElement>) => void
  placeholder?: string
  error?: string
  type?: string
}

export default function AddressField({ label, value, onChange, placeholder, error, type = 'text' }: Props) {
  return (
    <div>
      <label className="block text-xs font-medium text-gray-500 mb-1">{label}</label>
      <input
        type={type}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-orange-400 transition-colors bg-gray-50 focus:bg-white"
      />
      {error && <p className="text-red-500 text-xs mt-1">{error}</p>}
    </div>
  )
}

export function emptyAddress() {
  return {
    type: 'HOME' as const,
    fullName: '',
    phone: '',
    line1: '',
    line2: '',
    city: '',
    state: '',
    pin: '',
    lat: null,
    lng: null,
  }
}

export function validateAddress(a: { fullName: string; phone: string; line1: string; city: string; state: string; pin: string }) {
  const errors: Record<string, string> = {}
  if (!a.fullName.trim()) errors.fullName = 'Required'
  if (!a.phone.trim()) errors.phone = 'Required'
  if (!a.line1.trim()) errors.line1 = 'Required'
  if (!a.city.trim()) errors.city = 'Required'
  if (!a.state.trim()) errors.state = 'Required'
  if (!a.pin.trim()) errors.pin = 'Required'
  return errors
}
