import { useEffect, useState } from 'react'
import { gatewayConfig } from '../lib/payments'
import { toRupees } from '../lib/money'
import type { Subscription } from '../types'
import PayOnlineButton from './PayOnlineButton'

/**
 * Running meal plans with money still due (paid part, or started before paying), each with "Pay online".
 * Plans awaiting their first payment have their own card on the page. Hidden while online payments are off.
 */
export default function UnpaidPlans({ subs, onPaid }: { subs: Subscription[]; onPaid: () => void }) {
  const [on, setOn] = useState(false)
  useEffect(() => {
    gatewayConfig().then((c) => setOn(!!c.enabled && !!c.subscriptions))
  }, [])
  const due = (s: Subscription) => (s.settlement?.totalAmount ?? s.price ?? 0) - (s.settlement?.paidAmount ?? 0)
  const unpaid = subs.filter((s) => ['ACTIVE', 'PAUSED'].includes(s.status) && s.settlement && s.settlement.status !== 'SETTLED' && due(s) > 0)
  if (!on || unpaid.length === 0) return null
  return (
    <div className="flex flex-col gap-3">
      {unpaid.map((s) => (
        <div key={s.id} className="bg-white rounded-3xl shadow-sm p-4 border border-amber-100">
          <p className="text-xs font-bold text-amber-700 mb-0.5">Waiting for payment</p>
          <p className="font-semibold text-gray-900 text-sm mb-3">
            {s.mealPlanName ?? 'Meal plan'} · ₹{toRupees(due(s))} due
          </p>
          <PayOnlineButton kind="subscription" id={s.id} amount={due(s)} onPaid={onPaid} />
        </div>
      ))}
    </div>
  )
}
