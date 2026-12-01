import { useEffect, useId, useState, type ReactNode } from 'react'
import { FiMapPin } from 'react-icons/fi'
import { cleanPincode, rememberedPincode, rememberPincode, usePincodeCheck } from '../lib/serviceability'
import PincodeStatus from './PincodeStatus'

interface Props {
  title?: string
  hint?: string
  compact?: boolean
  className?: string
  children?: ReactNode
}

/** Minimal "Do we deliver to you?" box. Checks as soon as 6 digits are typed and remembers the last pincode. */
export default function PincodeChecker({ title = 'Check delivery to your area', hint, compact = false, className = '', children }: Props) {
  const id = useId()
  const [pin, setPin] = useState(rememberedPincode)
  const state = usePincodeCheck(pin)

  useEffect(() => {
    if (state.status === 'serviceable' || state.status === 'unserviceable') rememberPincode(state.pincode)
  }, [state])

  return (
    <div className={`bg-white rounded-2xl border border-gray-100 shadow-sm ${compact ? 'p-3' : 'p-4 md:p-5'} ${className}`}>
      <label htmlFor={id} className="block text-sm font-bold text-gray-800 mb-1">
        {title}
      </label>
      {hint && <p className="text-xs text-gray-500 mb-2">{hint}</p>}
      <div className="relative max-w-xs">
        <FiMapPin className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
        <input
          id={id}
          value={pin}
          onChange={(e) => setPin(cleanPincode(e.target.value))}
          inputMode="numeric"
          autoComplete="postal-code"
          maxLength={6}
          placeholder="Enter 6-digit pincode"
          className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-gray-200 bg-gray-50 focus:bg-white text-sm tracking-wider outline-none focus:border-orange-400 transition-colors"
        />
      </div>
      <PincodeStatus state={state} compact={compact} />
      {children}
    </div>
  )
}
