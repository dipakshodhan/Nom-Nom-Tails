import PageHero from '../components/PageHero'
import Puppy from '../components/Puppy'
import ShareButton from '../components/ShareButton'
import { pageUrl } from '../lib/share'
import type React from 'react'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { FiAlertTriangle, FiChevronRight, FiPlus, FiRepeat } from 'react-icons/fi'
import { GiBowlOfRice, GiCookingPot, GiPawPrint } from 'react-icons/gi'
import FadeImage from '../components/FadeImage'
import MealPlanCard from '../components/MealPlanCard'
import ReorderCard from '../components/ReorderCard'
import { useAuth } from '../context/AuthContext'
import { usePlanCatalog } from '../hooks/usePlanCatalog'
import { lastReorderable } from '../hooks/useReorder'
import { OrdersApi, PetsApi, ProductsApi, SubscriptionsApi } from '../lib/api'
import { dayPrice, deliveryPerDay, mealOptions, rupees, sizeForWeight } from '../lib/sizing'
import VetNote from '../components/VetNote'
import type { Order, Pet, Product, Subscription } from '../types'

const productsApi = new ProductsApi()
const subscriptionsApi = new SubscriptionsApi()
const petsApi = new PetsApi()
const ordersApi = new OrdersApi()

const todayIST = () => new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10)
// Booked plans waiting for payment show too, so the customer knows we have them.
const isLive = (s: Subscription) =>
  s.status === 'PAUSED' || s.status === 'PENDING' || (s.status === 'ACTIVE' && !!s.endDate && s.endDate > todayIST())
const fmt = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })

/** Cheapest day of a sized dish for this weight (or from its smallest size), fewest meals, delivery included. */
function perDay(p: Product, weightKg?: number) {
  const s = p.sizing
  if (!s) return null
  const sizes = weightKg ? [sizeForWeight(s, weightKg)].filter((x) => x != null) : s.sizes
  const days = sizes.flatMap((size) => s.styles.map((st) => dayPrice(s, size, st.id, 0, Math.min(...mealOptions(s))))).filter((v): v is number => v != null)
  return days.length ? Math.min(...days) + deliveryPerDay(s) : null
}

function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="mb-6 md:mb-8">
      <div className="flex items-center justify-between mb-2.5">
        <h2 className="font-display text-lg md:text-xl text-gray-900">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

/**
 * My Pet: everything for the customer's own dog in one place.
 * Their dog's profile and daily portion, their plan (pause, skip, change),
 * the dishes they can subscribe to, and meal plans when the kitchen has any.
 */
export default function Premium() {
  const { user, token } = useAuth()
  const navigate = useNavigate()
  const { plans, recommendFor } = usePlanCatalog()
  const [dishes, setDishes] = useState<Product[] | null>(null)
  const [pets, setPets] = useState<Pet[] | null>(null)
  const [subs, setSubs] = useState<Subscription[]>([])
  const [lastOrder, setLastOrder] = useState<Order | undefined>()

  useEffect(() => {
    productsApi
      .list()
      .then((list) => setDishes(list.filter((p) => p.isActive && p.sizing)))
      .catch(() => setDishes([]))
  }, [])

  useEffect(() => {
    if (!token) {
      setPets([])
      setSubs([])
      setLastOrder(undefined)
      return
    }
    petsApi.list(token).then(setPets).catch(() => setPets([]))
    subscriptionsApi.listMine(token).then((l) => setSubs(l.filter(isLive))).catch(() => {})
    ordersApi.listMine(token).then((l) => setLastOrder(lastReorderable(l))).catch(() => {})
  }, [token])

  const activePlans = plans ?? []
  const subscribedPlanIds = new Set(subs.flatMap((s) => (s.mealPlanId ? [s.mealPlanId] : [])))
  const firstPet = pets?.[0]
  const go = (to: string) => (token ? navigate(to) : navigate('/login', { state: { from: to } }))

  return (
    <div className="max-w-lg md:max-w-3xl lg:max-w-6xl mx-auto px-4 md:px-6 pb-8">
      <PageHero
        wide
        className="mb-5 md:pt-6 md:mb-7"
        eyebrow="My pet"
        title={firstPet ? `${firstPet.name}'s corner` : 'Your furbaby'}
        sub="Profile, daily meals and plan in one place."
        right={
          <ShareButton
            variant="pill"
            className="!px-3 !py-1 text-xs"
            share={{ url: pageUrl('/premium'), title: 'Furbaby meal plans | Nom Nom Tails', text: 'Fresh daily meals for furbabies from Nom Nom Tails, delivered in North Bengaluru 🐾' }}
          />
        }
      />

      <div className="md:grid md:grid-cols-2 md:gap-6">
        {/* 1. Your dog */}
        <Section
          title="Your furbaby"
          action={
            pets && pets.length > 0 ? (
              <button onClick={() => navigate('/pets/new')} className="flex items-center gap-1 text-sm font-semibold text-orange-700">
                <FiPlus size={14} /> Add furbaby
              </button>
            ) : null
          }
        >
          {pets && pets.length > 0 ? (
            <div className="flex flex-col gap-2.5">
              {pets.map((pet) => {
                const rec = recommendFor(pet)
                return (
                  <button
                    key={pet.id}
                    onClick={() => navigate('/pets')}
                    className="lift w-full text-left bg-white rounded-3xl ring-1 ring-orange-100 shadow-sm p-3.5 flex items-center gap-3"
                  >
                    <span className="w-12 h-12 rounded-full bg-orange-100 text-orange-700 flex items-center justify-center font-display text-xl shrink-0">
                      {pet.name.charAt(0).toUpperCase()}
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block font-bold text-gray-900 leading-tight">{pet.name}</span>
                      <span className="block text-xs text-gray-500">
                        {pet.weightKg} kg · about {rec.grams} g of food a day
                      </span>
                    </span>
                    <FiChevronRight className="text-gray-300 shrink-0" />
                  </button>
                )
              })}
            </div>
          ) : (
            <div className="bg-white rounded-3xl ring-1 ring-orange-100 shadow-sm p-4 md:p-5">
              <div className="flex items-center gap-3">
                <span className="w-16 h-16 rounded-2xl bg-orange-50 ring-1 ring-orange-100 flex items-end justify-center shrink-0 overflow-hidden" aria-hidden>
                  <Puppy size={56} className="-mb-1.5" />
                </span>
                <div className="min-w-0">
                  <p className="brand-label text-xs text-orange-700">Get started</p>
                  <p className="font-display text-lg font-extrabold text-cocoa leading-tight">Tell us about your furbaby</p>
                  <p className="text-xs text-gray-500 mt-0.5">4 quick steps, about a minute.</p>
                </div>
              </div>
              <ul className="grid grid-cols-3 gap-2 mt-4">
                {[
                  { icon: <GiPawPrint size={18} />, text: 'The right size' },
                  { icon: <GiCookingPot size={18} />, text: 'Grams a day' },
                  { icon: <FiAlertTriangle size={17} />, text: 'Allergy alerts' },
                ].map((b) => (
                  <li key={b.text} className="flex flex-col items-center text-center gap-1.5 rounded-2xl bg-orange-50/70 py-2.5 px-1">
                    <span className="w-9 h-9 rounded-xl bg-orange-500 text-white flex items-center justify-center shadow-md shadow-black/10" aria-hidden>
                      {b.icon}
                    </span>
                    <span className="text-[11px] font-bold leading-tight text-cocoa">{b.text}</span>
                  </li>
                ))}
              </ul>
              <button onClick={() => go('/pets/new')} className="mt-4 w-full bg-orange-500 hover:bg-orange-400 text-cocoa font-bold py-3 rounded-2xl text-sm flex items-center justify-center gap-1.5 shadow-md shadow-black/10 transition-colors">
                <FiPlus size={16} /> {user ? 'Add my furbaby' : 'Log in to add my furbaby'}
              </button>
            </div>
          )}
        </Section>

        {/* 2. Your plan */}
        <Section title="Your plan">
          {subs.length > 0 ? (
            <div className="flex flex-col gap-2.5">
              {subs.map((s) => {
                const dish = dishes?.find((d) => d.id === s.productId)
                const name = s.mealPlanName ?? dish?.name ?? 'Meal plan'
                return (
                  <button
                    key={s.id}
                    onClick={() => navigate('/subscriptions')}
                    className="lift w-full text-left bg-white rounded-3xl ring-1 ring-orange-100 shadow-sm p-3.5 flex items-center gap-3"
                  >
                    <span className="w-12 h-12 rounded-xl bg-orange-50 text-orange-700 flex items-center justify-center shrink-0">
                      <FiRepeat size={20} />
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block font-bold text-gray-900 leading-tight truncate">{name}</span>
                      <span className="block text-xs text-gray-500">
                        {s.status === 'PENDING' ? 'Awaiting payment' : s.status === 'PAUSED' ? 'Paused' : 'Active'}
                        {s.status === 'PENDING' && s.startDate ? ` · starts ${fmt(s.startDate)} once paid` : s.endDate ? ` · until ${fmt(s.endDate)}` : ''}
                      </span>
                      {s.status !== 'PENDING' && <span className="block text-xs font-semibold text-orange-700 mt-0.5">Pause, skip or change</span>}
                    </span>
                    <FiChevronRight className="text-gray-300 shrink-0" />
                  </button>
                )
              })}
            </div>
          ) : (
            <div className="bg-white rounded-3xl ring-1 ring-orange-100 shadow-sm p-4">
              <p className="font-bold text-gray-900 text-sm">No plan yet</p>
              <p className="text-xs text-gray-500 mt-0.5">
                Try a dish for a day, then save with a weekly or monthly plan. Pause or skip any time.
              </p>
            </div>
          )}
          {lastOrder && (
            <div className="mt-3">
              <ReorderCard order={lastOrder} />
            </div>
          )}
        </Section>
      </div>

      {/* 3. Daily meals you can subscribe to */}
      <Section title="Daily meals for your furbaby">
        {dishes === null ? (
          <div className="h-28 rounded-2xl skeleton-shimmer" />
        ) : dishes.length === 0 ? (
          <p className="text-sm text-gray-500 bg-white rounded-2xl p-4">
            No daily meals right now. See all dishes on <Link to="/" className="text-orange-700 font-semibold">Home</Link>.
          </p>
        ) : (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-3 md:gap-4">
            {dishes.map((d, i) => {
              const price = perDay(d, firstPet?.weightKg)
              const s = d.sizing!
              const offs = s.terms.filter((t) => t.discountPct > 0).map((t) => `${t.label.toLowerCase()} ${t.discountPct}% off`)
              return (
                <Link
                  key={d.id}
                  to={`/dish/${d.slug || d.id}`}
                  state={{ product: d }}
                  className="stagger lift bg-white rounded-3xl ring-1 ring-orange-100 shadow-sm overflow-hidden flex"
                  style={{ '--i': i } as React.CSSProperties}
                >
                  {d.imageUrl ? (
                    <FadeImage src={d.imageUrl} alt="" className="w-28 h-auto min-h-28 object-cover shrink-0" />
                  ) : (
                    <span className="w-28 bg-orange-50 flex items-center justify-center text-3xl shrink-0"><GiBowlOfRice size={32} className="text-orange-700" aria-hidden /></span>
                  )}
                  <span className="p-3 flex-1 min-w-0 flex flex-col">
                    <span className="font-bold text-gray-900 leading-tight">{d.name}</span>
                    {price != null && (
                      <span className="text-sm text-gray-700 mt-0.5">
                        {firstPet ? `For ${firstPet.name}: ` : 'From '}
                        <b>₹{rupees(price)}</b>/day
                      </span>
                    )}
                    <span className="text-[11px] text-gray-500 mt-0.5">
                      {mealOptions(s).map((n) => String(n)).join(' or ')} {Math.max(...mealOptions(s)) === 1 ? 'meal' : 'meals'} a day · {s.weeklyDelivery ? 'frozen, delivered weekly' : 'fresh every morning'}
                    </span>
                    <span className="mt-auto pt-2 flex flex-wrap gap-1">
                      {s.trial && <span className="text-[10px] font-semibold bg-orange-50 text-orange-700 rounded-full px-2 py-0.5">Try 1 day</span>}
                      {offs.map((o) => (
                        <span key={o} className="text-[10px] font-semibold bg-orange-50 text-orange-700 rounded-full px-2 py-0.5">
                          {o.charAt(0).toUpperCase() + o.slice(1)}
                        </span>
                      ))}
                    </span>
                  </span>
                </Link>
              )
            })}
          </div>
        )}
        <VetNote className="mt-4 md:max-w-3xl" />
      </Section>

      {/* 4. Meal plans: only when the kitchen has set some up */}
      {activePlans.length > 0 && (
        <Section title="Meal plans">
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6 items-start">
            {activePlans.map((plan, i) => (
              <div key={plan.id} className="stagger" style={{ '--i': i } as React.CSSProperties}>
                <MealPlanCard
                  plan={plan}
                  isSubscribed={subscribedPlanIds.has(plan.id)}
                  onSubscribe={(p) => (token ? navigate('/subscription-checkout', { state: { plan: p } }) : navigate('/login', { state: { from: '/premium' } }))}
                />
              </div>
            ))}
          </div>
        </Section>
      )}
    </div>
  )
}
