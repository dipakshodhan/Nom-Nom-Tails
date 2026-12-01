import { FiAlertCircle, FiCheckCircle, FiLoader, FiRefreshCw } from 'react-icons/fi'
import { FaWhatsapp } from 'react-icons/fa'
import { whatsappEnquiryUrl, type PincodeState } from '../lib/serviceability'

/** Shows the result of a pincode check: delivers here, out of coverage (with WhatsApp enquiry), checking, or error. */
export default function PincodeStatus({ state, compact = false }: { state: PincodeState; compact?: boolean }) {
  switch (state.status) {
    case 'idle':
      return null
    case 'invalid':
      return (
        <p className="flex items-center gap-1.5 text-xs text-red-600 mt-2" role="status">
          <FiAlertCircle size={13} /> Enter a valid 6-digit pincode.
        </p>
      )
    case 'checking':
      return (
        <p className="flex items-center gap-1.5 text-xs text-gray-500 mt-2" role="status">
          <FiLoader size={13} className="animate-spin" /> Checking delivery to {state.pincode}…
        </p>
      )
    case 'serviceable':
      return (
        <div
          className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-green-50 border border-green-200 text-green-800 text-xs font-semibold px-3 py-1.5"
          role="status"
        >
          <FiCheckCircle size={14} className="text-green-600 shrink-0" />
          <span>
            We deliver to {state.areaName || 'your area'} ({state.pincode})
          </span>
        </div>
      )
    case 'unserviceable':
      return <OutOfCoverage pincode={state.pincode} compact={compact} />
    case 'error':
      return (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-red-600" role="status">
          <FiAlertCircle size={13} /> We couldn't check this pincode right now.
          <button type="button" onClick={state.retry} className="inline-flex items-center gap-1 font-semibold text-orange-700 underline">
            <FiRefreshCw size={12} /> Try again
          </button>
        </div>
      )
  }
}

export function OutOfCoverage({ pincode, compact = false }: { pincode: string; compact?: boolean }) {
  return (
    <div className={`mt-2 rounded-xl border border-orange-200 bg-orange-50 ${compact ? 'p-3' : 'p-4'}`} role="status">
      <p className="text-sm text-gray-800 leading-relaxed">
        We don't deliver to <b>{pincode}</b> yet, but we're expanding across Bengaluru! Tap below to enquire about delivery to your
        area.
      </p>
      <a
        href={whatsappEnquiryUrl(pincode)}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-3 inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-[#1f8f4e] hover:bg-[#187540] text-white font-bold text-sm px-4 py-2.5 transition-colors"
      >
        <FaWhatsapp size={18} /> Enquire on WhatsApp
      </a>
    </div>
  )
}
