import ShareButton from '../components/ShareButton'
import { pageUrl } from '../lib/share'
import { GiPawPrint } from 'react-icons/gi'
import type React from 'react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FiStar } from 'react-icons/fi'
import MealPlanCard from '../components/MealPlanCard'
import { MealPlanSkeleton } from '../components/Skeletons'
import { useAuth } from '../context/AuthContext'
import { MealPlansApi, SubscriptionsApi } from '../lib/api'
import type { MealPlan } from '../types'

const mealPlansApi = new MealPlansApi()
const subscriptionsApi = new SubscriptionsApi()

export default function Premium() {
  const { user, token } = useAuth()
  const navigate = useNavigate()
  const [plans, setPlans] = useState<MealPlan[]>([])
  const [subscribed, setSubscribed] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    mealPlansApi
      .list()
      .then((list) => setPlans(list.filter((p) => p.isActive)))
      .catch(() => setError('Failed to load meal plans.'))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    if (!token) return
    subscriptionsApi
      .listMine(token)
      .then((subs) => setSubscribed(new Set(subs.filter((s) => s.status === 'ACTIVE' || s.status === 'PAUSED').flatMap((s) => (s.mealPlanId ? [s.mealPlanId] : [])))))
      .catch(() => {})
  }, [token])

  const onSubscribe = (plan: MealPlan) => {
    if (!user || !token) {
      navigate('/login', { state: { from: '/premium' } })
      return
    }
    navigate('/subscription-checkout', { state: { plan } })
  }

  return (
    <div className="max-w-lg md:max-w-3xl lg:max-w-6xl mx-auto px-4 md:px-6">
      <div className="pt-6 pb-4 md:pt-10 md:pb-6">
        <div className="flex items-center gap-2 mb-1">
          <FiStar size={20} className="text-orange-700" />
          <span className="text-orange-700 font-semibold text-sm uppercase tracking-wide">Premium</span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-2xl md:text-4xl font-extrabold text-gray-900 tracking-tight">Meal Plans</h1>
          <ShareButton
            variant="pill"
            share={{ url: pageUrl('/premium'), title: 'Dog meal plans | Nom Nom Tails', text: 'Fresh daily dog meal plans from Nom Nom Tails, delivered in North Bengaluru 🐾' }}
          />
        </div>
        <p className="text-gray-400 text-sm md:text-base mt-1">Subscribe for daily fresh meals, delivered right to your door 🚪</p>
        {subscribed.size > 0 && (
          <button
            onClick={() => navigate('/subscriptions')}
            className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-orange-700 bg-orange-50 border border-orange-100 px-3.5 py-1.5 rounded-full"
          >
            Pause, skip or change my plan →
          </button>
        )}
        {user && (
          <button
            onClick={() => navigate('/pets')}
            className="mt-3 ml-2 inline-flex items-center gap-1.5 text-sm font-semibold text-gray-600 bg-white border border-gray-200 px-3.5 py-1.5 rounded-full"
          >
            Which plan suits my dog?
          </button>
        )}
      </div>
      <div className="relative overflow-hidden bg-orange-500 kibble rounded-2xl md:rounded-3xl p-4 md:p-6 mb-5 md:mb-8 text-cocoa shadow-lg shadow-orange-200/60">
        <span className="absolute -right-6 -bottom-8 w-20 h-20 md:w-28 md:h-28 rounded-full bg-peach/50" aria-hidden />
        <span className="absolute right-4 top-4 w-3 h-3 md:w-4 md:h-4 rounded-full bg-cocoa" aria-hidden />
        <p className="relative flex items-center gap-2.5 font-display text-lg md:text-2xl mb-1">
          <span className="w-9 h-9 md:w-11 md:h-11 rounded-full bg-white flex items-center justify-center shrink-0 animate-float" aria-hidden>
            <GiPawPrint className="text-orange-500 w-5 h-5 md:w-6 md:h-6" />
          </span>
          Why subscribe?
        </p>
        <div className="relative grid grid-cols-3 gap-2 md:gap-3 text-center text-xs md:text-sm font-semibold mt-2 md:max-w-xl">
          {['Save up to 20%', 'Daily delivery', 'Auto-renewal'].map((t, i) => (
            <div key={t} className="stagger bg-white/85 text-cocoa rounded-full py-2 md:py-2.5 px-1" style={{ '--i': i + 1 } as React.CSSProperties}>
              {t}
            </div>
          ))}
        </div>
      </div>
      {loading ? (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6 pb-8">
          <MealPlanSkeleton />
          <MealPlanSkeleton />
        </div>
      ) : error ? (
        <div className="text-center py-16">
          <p className="text-4xl mb-3">😿</p>
          <p className="text-gray-500">{error}</p>
        </div>
      ) : plans.length === 0 ? (
        <div className="text-center py-16">
          <p className="text-4xl mb-3">🌟</p>
          <p className="text-gray-500">No meal plans available yet. Check back soon!</p>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6 items-start pb-8">
          {plans.map((plan, i) => (
            <div key={plan.id} className="stagger" style={{ '--i': i } as React.CSSProperties}>
            <MealPlanCard plan={plan} isSubscribed={subscribed.has(plan.id)} onSubscribe={onSubscribe} />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
