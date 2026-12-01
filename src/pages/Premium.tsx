import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FiStar } from 'react-icons/fi'
import MealPlanCard from '../components/MealPlanCard'
import Spinner from '../components/Spinner'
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
      .then((subs) => setSubscribed(new Set(subs.filter((s) => s.status === 'ACTIVE').map((s) => s.mealPlanId))))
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
    <div className="max-w-lg mx-auto px-4">
      <div className="pt-6 pb-4">
        <div className="flex items-center gap-2 mb-1">
          <FiStar size={20} className="text-orange-500" />
          <span className="text-orange-500 font-semibold text-sm uppercase tracking-wide">Premium</span>
        </div>
        <h1 className="text-2xl font-bold text-gray-900">Meal Plans</h1>
        <p className="text-gray-400 text-sm mt-1">Subscribe for daily fresh meals, delivered right to your door 🚪</p>
      </div>
      <div className="bg-gradient-to-r from-orange-500 to-orange-400 rounded-2xl p-4 mb-5 text-white">
        <p className="font-bold text-base mb-1">Why subscribe?</p>
        <div className="grid grid-cols-3 gap-2 text-center text-xs mt-2">
          {['Save up to 20%', 'Daily delivery', 'Auto-renewal'].map((t) => (
            <div key={t} className="bg-white/20 rounded-xl py-2 px-1">
              {t}
            </div>
          ))}
        </div>
      </div>
      {loading ? (
        <Spinner fullPage />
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
        <div className="flex flex-col gap-4 pb-8">
          {plans.map((plan) => (
            <MealPlanCard key={plan.id} plan={plan} isSubscribed={subscribed.has(plan.id)} onSubscribe={onSubscribe} />
          ))}
        </div>
      )}
    </div>
  )
}
