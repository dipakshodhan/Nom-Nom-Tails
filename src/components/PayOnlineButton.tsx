import { useEffect, useState } from 'react'
import { FiCreditCard } from 'react-icons/fi'
import { useAuth } from '../context/AuthContext'
import { gatewayConfig, payOnline, type GatewayConfig, type PayKind } from '../lib/payments'
import { toRupees } from '../lib/money'

/**
 * "Pay ₹X online" for an unpaid order or meal plan. Shows nothing while online payments are switched
 * off in the admin app, so customers keep paying from the WhatsApp invoice as before.
 */
export default function PayOnlineButton({
  kind,
  id,
  amount,
  onPaid,
  className = '',
}: {
  kind: PayKind
  id: string
  /** Amount due in paise, for the label. */
  amount?: number | null
  onPaid?: () => void
  className?: string
}) {
  const { token } = useAuth()
  const [config, setConfig] = useState<GatewayConfig | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [paid, setPaid] = useState(false)

  useEffect(() => {
    let live = true
    gatewayConfig().then((c) => live && setConfig(c))
    return () => {
      live = false
    }
  }, [])

  if (!token || !config?.enabled || !(kind === 'order' ? config.orders : config.subscriptions)) return null
  if (paid) return <p className={`text-sm font-semibold text-green-700 ${className}`}>✓ Paid. Thank you!</p>

  const pay = async () => {
    setBusy(true)
    setMessage('')
    try {
      const result = await payOnline(token, kind, id)
      if (result === 'paid') {
        setPaid(true)
        onPaid?.()
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Payment failed. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={className}>
      <button
        type="button"
        onClick={pay}
        disabled={busy}
        className="w-full flex items-center justify-center gap-2 bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white font-bold py-3 rounded-xl text-sm transition-colors"
      >
        {busy ? <span className="loading loading-spinner loading-xs" /> : <FiCreditCard size={15} />}
        Pay{amount ? ` ₹${toRupees(amount)}` : ''} online
      </button>
      <p className="text-[11px] text-gray-500 mt-1 text-center">UPI, card or net banking{config.testMode ? ' · test mode, no real money' : ''}</p>
      {message && <p className="text-xs text-red-600 mt-1 text-center">{message}</p>}
    </div>
  )
}
