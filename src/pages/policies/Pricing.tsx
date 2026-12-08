import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { API_BASE, MealPlansApi, ProductsApi } from '../../lib/api'
import { taxNote, useBusiness } from '../../lib/business'
import { toRupees } from '../../lib/money'
import { deliveryPerDay } from '../../lib/sizing'
import type { MealPlan, Product } from '../../types'
import PolicyLayout, { List, Section } from './PolicyLayout'

const link = 'font-semibold text-orange-700 underline'

/** Live prices of every dish and plan on sale (payment gateways ask for a pricing page). */
export default function Pricing() {
  const [products, setProducts] = useState<Product[] | null>(null)
  const [plans, setPlans] = useState<MealPlan[]>([])
  const [streetie, setStreetie] = useState<number | null>(null)
  const [error, setError] = useState(false)
  const b = useBusiness()

  useEffect(() => {
    let alive = true
    new ProductsApi().list().then((p) => alive && setProducts(p), () => alive && setError(true))
    new MealPlansApi().list().then((p) => alive && setPlans(p), () => {})
    fetch(`${API_BASE}/api/community-meal`)
      .then((r) => r.json())
      .then((b: { data?: { enabled: boolean; price: number } }) => alive && b.data?.enabled && setStreetie(b.data.price))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  const fees = [...new Set((products ?? []).flatMap((p) => (p.sizing ? [p.sizing.deliveryFeePerDay] : [])))]
  const discounts = new Map<string, number>()
  for (const p of products ?? []) for (const t of p.sizing?.terms ?? []) if (t.discountPct > 0) discounts.set(t.label, Math.max(discounts.get(t.label) ?? 0, t.discountPct))

  return (
    <PolicyLayout title="Pricing" intro={`All prices in ₹, delivery and ${taxNote(b)}`}>
      <Section title="Dishes">
        {error && <p className="text-red-600">We couldn’t load prices right now. Please see the <Link to="/premium" className={link}>menu</Link>.</p>}
        {!products && !error && <p className="text-gray-400">Loading prices…</p>}
        {products && (
          <div className="divide-y divide-gray-100 rounded-xl border border-gray-100">
            {products.map((p) => (
              <Link key={p.id} to={`/dish/${p.slug || p.id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-orange-50">
                <span className="font-medium text-gray-800">{p.name}</span>
                <span className="font-bold text-cocoa whitespace-nowrap">
                  {p.sizing ? <>from ₹{toRupees(p.price + deliveryPerDay(p.sizing))}/day</> : <>₹{toRupees(p.price)}</>}
                </span>
              </Link>
            ))}
          </div>
        )}
        <p className="text-xs text-gray-500">Dishes for your furbaby’s weight are priced by size. Open a dish to see every size and price.</p>
      </Section>
      {plans.length > 0 && (
        <Section title="Meal plans">
          <div className="divide-y divide-gray-100 rounded-xl border border-gray-100">
            {plans.map((p) => (
              <div key={p.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <span className="font-medium text-gray-800">{p.name}</span>
                <span className="font-bold text-cocoa whitespace-nowrap">₹{toRupees(p.price)}/month</span>
              </div>
            ))}
          </div>
        </Section>
      )}
      <Section title="How pricing works">
        <List
          items={[
            'Prices are in Indian Rupees, rounded to whole rupees.',
            b.gstin ? 'GST is included. Your GST invoice shows the split.' : 'All taxes are included. You get an invoice for every paid order.',
            fees.length === 1
              ? `Delivery (₹${toRupees(fees[0])} per delivery day) is included. No charges at the door.`
              : 'Delivery is included in every price. No charges at the door.',
            ...(discounts.size > 0
              ? [`Plan savings: ${[...discounts].map(([label, pct]) => `${label} ${pct}% off`).join(', ')}.`]
              : []),
            ...(streetie ? [`Feed a streetie: ₹${toRupees(streetie)} per meal, added at checkout.`] : []),
            'Coupons, when you have one, are applied at checkout.',
          ]}
        />
      </Section>
    </PolicyLayout>
  )
}
