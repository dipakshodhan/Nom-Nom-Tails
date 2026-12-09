import { useEffect, useState } from 'react'
import ThankYouPup from '../components/ThankYouPup'
import { Link, useNavigate } from 'react-router-dom'
import { FiArrowLeft, FiArrowRight, FiLoader, FiLock, FiShoppingBag, FiTruck } from 'react-icons/fi'
import { GiPawHeart } from 'react-icons/gi'
import ShareButton from '../components/ShareButton'
import { STREETIE_MEAL_ALT, STREETIE_MEAL_PHOTO_TIGHT } from '../lib/streetieMeal'
import { COMMUNITY_MEAL_RUPEES, STATS } from '../components/CommunityStory'
import { CountUp, useCommunityMeal } from '../components/MealsTicker'
import { useAuth } from '../context/AuthContext'
import { useImpact } from '../hooks/useImpact'
import { pageUrl } from '../lib/share'

/** Streetie meals to serve each month (the hero ring), when the API does not send the owner's goal. */
const MONTHLY_GOAL_MEALS = 5000

interface Tier {
  level: number
  label: string
  min: number
  emoji: string
}

// Badges a customer earns as their kindness (₹, from paid orders, plans and sponsorships) grows.
const TIERS: Tier[] = [
  { level: 1, label: 'Friend', min: 0, emoji: '🌱' },
  { level: 2, label: 'Supporter', min: 501, emoji: '🤝' },
  { level: 3, label: 'Caregiver', min: 2501, emoji: '🐕' },
  { level: 4, label: 'Protector', min: 5001, emoji: '🛡️' },
  { level: 5, label: 'Guardian', min: 10001, emoji: '🦅' },
  { level: 6, label: 'Champion', min: 20001, emoji: '🏆' },
]

const tierFor = (total: number) => TIERS.findLast((t) => total >= t.min) ?? TIERS[0]
const nextTier = (total: number) => TIERS.find((t) => total < t.min) ?? null

const SHARE = {
  url: pageUrl('/kindness'),
  title: 'Feed community dogs with Nom Nom Tails',
  text: '5% of every Nom Nom Tails order feeds community dogs in Bengaluru 🐕 Take a look:',
}

export default function Kindness() {
  const navigate = useNavigate()
  const { token } = useAuth()
  const { impact, loading } = useImpact(token)

  return (
    <div className="max-w-lg md:max-w-2xl mx-auto px-4">
      <div className="pt-6 pb-4 flex items-center gap-3">
        <button onClick={() => navigate(-1)} className="p-2 -ml-2 rounded-full hover:bg-orange-100 transition-colors" aria-label="Back">
          <FiArrowLeft size={20} className="text-cocoa" />
        </button>
        <h1 className="font-display text-2xl font-extrabold text-cocoa flex-1">Kindness</h1>
        <ShareButton variant="pill" label="Share" share={SHARE} />
      </div>

      <CommunityHero />
      <ThankYouPup className="mt-4" />

      <section className="mt-4" aria-label="Your impact">
        {loading ? (
          <div className="flex items-center justify-center py-12 gap-2 text-gray-400">
            <FiLoader size={18} className="animate-spin" /> Loading your impact…
          </div>
        ) : token ? (
          <MemberImpact total={impact?.kindnessRupees ?? 0} orders={impact?.paidOrders ?? 0} />
        ) : (
          <GuestImpact />
        )}
      </section>

      <HowItWorks />
      <FeederStats />
    </div>
  )
}

/** The big community count: all streetie meals served, this month's progress ring, and the sponsor button. */
function CommunityHero() {
  const offer = useCommunityMeal()
  const served = offer?.mealsServed ?? 0
  const month = offer?.mealsServedThisMonth ?? 0
  return (
    <section className="relative overflow-hidden rounded-3xl bg-cocoa text-white p-5 md:p-7 shadow-lg shadow-cocoa/20">
      <span className="absolute -right-20 -top-20 w-64 h-64 rounded-full bg-orange-500/25 blur-2xl" aria-hidden />
      <div className="relative flex items-center gap-4">
        <div className="flex-1 min-w-0">
          <p className="font-label text-[11px] font-semibold tracking-[0.2em] uppercase text-orange-400">Community kindness</p>
          {served > 0 ? (
            <>
              <p className="font-display text-5xl md:text-6xl font-extrabold leading-none mt-2 text-white">
                <CountUp value={served} />
              </p>
              <p className="text-sm font-bold mt-1">streetie meals served</p>
            </>
          ) : (
            <p className="font-display text-3xl font-extrabold leading-tight mt-2">Every order feeds streeties</p>
          )}
          <p className="text-xs text-white/70 mt-1.5">
            <b className="text-orange-400">5%</b> of every order, plus every ₹{COMMUNITY_MEAL_RUPEES} meal sponsored.
          </p>
        </div>
        <ProgressRing value={month} goal={offer?.monthlyGoal || MONTHLY_GOAL_MEALS} />
      </div>
      <div className="relative grid grid-cols-2 gap-2 mt-5">
        <Link
          to="/sponsor"
          className="flex items-center justify-center gap-1.5 rounded-2xl bg-orange-500 hover:bg-orange-400 text-cocoa font-extrabold text-sm py-3 transition-colors"
        >
          <GiPawHeart size={17} /> Sponsor meals
        </Link>
        <Link
          to="/"
          className="flex items-center justify-center gap-1.5 rounded-2xl bg-white/10 hover:bg-white/15 ring-1 ring-white/20 font-bold text-sm py-3 transition-colors"
        >
          Order food <FiArrowRight size={15} />
        </Link>
      </div>
    </section>
  )
}

/** A ring that fills toward this month's meal goal. */
function ProgressRing({ value, goal }: { value: number; goal: number }) {
  const pct = Math.min(1, value / goal)
  const [shown, setShown] = useState(0)
  useEffect(() => {
    const t = setTimeout(() => setShown(pct), 150)
    return () => clearTimeout(t)
  }, [pct])
  const r = 42
  const c = 2 * Math.PI * r
  return (
    <div className="relative shrink-0 w-[118px] h-[118px] md:w-[140px] md:h-[140px]" role="img" aria-label={`${value} of ${goal} meals this month`}>
      <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90">
        <circle cx="50" cy="50" r={r} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="9" />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke="#f48229"
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - shown)}
          style={{ transition: 'stroke-dashoffset 1.4s cubic-bezier(.2,.8,.2,1)' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <p className="font-display text-2xl font-extrabold leading-none">
          <CountUp value={value} />
        </p>
        <p className="text-[10px] text-white/70 mt-0.5 leading-tight">
          of {goal.toLocaleString('en-IN')}
          <br />
          this month
        </p>
      </div>
    </div>
  )
}

/** The signed-in customer's own kindness: rupees, meals, orders, current badge and the badge shelf. */
function MemberImpact({ total, orders }: { total: number; orders: number }) {
  const { user } = useAuth()
  const tier = tierFor(total)
  const next = nextTier(total)
  const from = tier.min
  const pct = next ? Math.min(100, Math.round(((total - from) / Math.max(1, next.min - from)) * 100)) : 100
  const meals = Math.floor(total / COMMUNITY_MEAL_RUPEES)
  const firstName = user?.name?.split(' ')[0]
  return (
    <div className="rounded-3xl bg-white ring-1 ring-orange-100 shadow-sm p-5">
      <p className="font-label text-[11px] font-semibold tracking-[0.2em] uppercase text-orange-700">
        {firstName ? `${firstName}'s impact` : 'Your impact'}
      </p>
      <div className="grid grid-cols-3 gap-2 mt-3">
        {[
          { value: <>₹<CountUp value={total} /></>, label: 'kindness' },
          { value: <CountUp value={meals} />, label: 'meals for streeties' },
          { value: <CountUp value={orders} />, label: 'paid orders' },
        ].map((s) => (
          <div key={s.label} className="rounded-2xl bg-orange-50 px-2 py-3 text-center">
            <p className="font-display text-xl font-extrabold text-cocoa leading-none">{s.value}</p>
            <p className="text-[10px] text-cocoa/70 mt-1 leading-tight">{s.label}</p>
          </div>
        ))}
      </div>

      <div className="flex items-center gap-3 mt-4">
        <span className="w-12 h-12 rounded-2xl bg-gradient-to-br from-orange-400 to-orange-500 flex items-center justify-center text-2xl shadow-md shadow-orange-200" aria-hidden>
          {tier.emoji}
        </span>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-extrabold text-cocoa">Kindness {tier.label}</p>
          <div className="h-2 rounded-full bg-orange-100 overflow-hidden mt-1.5">
            <div className="h-full rounded-full bg-orange-500" style={{ width: `${pct}%`, transition: 'width 1s ease-out' }} />
          </div>
          <p className="text-[11px] text-gray-500 mt-1">
            {next ? (
              <>
                ₹{(next.min - total).toLocaleString('en-IN')} more to <b className="text-cocoa">{next.label}</b>
              </>
            ) : (
              'Top badge reached. Thank you!'
            )}
          </p>
        </div>
      </div>

      <BadgeShelf earnedUpTo={tier.level} />
      {total === 0 && (
        <p className="text-xs text-gray-500 text-center mt-3">Your first paid order or sponsored meal starts your shelf.</p>
      )}
    </div>
  )
}

function GuestImpact() {
  return (
    <div className="rounded-3xl bg-white ring-1 ring-orange-100 shadow-sm p-5">
      <p className="font-label text-[11px] font-semibold tracking-[0.2em] uppercase text-orange-700">Your impact</p>
      <p className="font-display text-xl font-extrabold text-cocoa mt-1">Earn kindness badges</p>
      <p className="text-xs text-gray-500 mt-0.5">Log in to see the meals your orders have served.</p>
      <BadgeShelf earnedUpTo={0} />
      <Link to="/login" className="mt-4 flex items-center justify-center gap-1.5 rounded-2xl bg-cocoa text-white font-bold text-sm py-3">
        Sign in to see mine <FiArrowRight size={15} />
      </Link>
    </div>
  )
}

/** The six badges in a row of round medals; earned ones in colour, the rest locked. */
function BadgeShelf({ earnedUpTo }: { earnedUpTo: number }) {
  return (
    <ul className="grid grid-cols-6 gap-1.5 mt-4">
      {TIERS.map((t) => {
        const earned = t.level <= earnedUpTo
        return (
          <li key={t.level} className="flex flex-col items-center text-center">
            <span
              className={`w-11 h-11 rounded-full flex items-center justify-center text-xl ring-2 ${
                earned ? 'bg-orange-50 ring-orange-400' : 'bg-gray-100 ring-gray-200'
              }`}
              aria-hidden
            >
              {earned ? t.emoji : <FiLock size={14} className="text-gray-400" />}
            </span>
            <span className={`text-[9px] font-bold mt-1 leading-tight ${earned ? 'text-cocoa' : 'text-gray-400'}`}>{t.label}</span>
            <span className="text-[8px] text-gray-400 leading-tight">₹{t.min.toLocaleString('en-IN')}+</span>
          </li>
        )
      })}
    </ul>
  )
}

/** Three short steps with brand icons. */
function HowItWorks() {
  const steps = [
    { icon: <FiShoppingBag size={18} />, title: 'You order or sponsor', text: `5% of every order, or ₹${COMMUNITY_MEAL_RUPEES} a meal` },
    { icon: <GiPawHeart size={20} />, title: 'We cook streetie meals', text: 'Fresh, every day, in our kitchen' },
    { icon: <FiTruck size={18} />, title: 'Feeders serve them', text: '100+ volunteers across North Bengaluru' },
  ]
  return (
    <section className="mt-4 rounded-3xl bg-white ring-1 ring-orange-100 shadow-sm p-5" aria-labelledby="how-kindness-works">
      <p id="how-kindness-works" className="font-label text-[11px] font-semibold tracking-[0.2em] uppercase text-orange-700">
        How it works
      </p>
      <ol className="mt-3 flex flex-col gap-3">
        {steps.map((s, i) => (
          <li key={s.title} className="flex items-center gap-3">
            <span className="relative shrink-0 w-11 h-11 rounded-2xl bg-gradient-to-br from-orange-400 to-orange-500 text-white flex items-center justify-center shadow-md shadow-orange-200" aria-hidden>
              {s.icon}
              <span className="absolute -top-1.5 -left-1.5 w-5 h-5 rounded-full bg-cocoa text-white text-[10px] font-extrabold flex items-center justify-center ring-2 ring-white">
                {i + 1}
              </span>
            </span>
            <div className="min-w-0">
              <p className="text-sm font-extrabold text-cocoa leading-tight">{s.title}</p>
              <p className="text-xs text-gray-500 leading-snug">{s.text}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}

/** What the kitchen does for streeties beyond the app, from our story. */
function FeederStats() {
  return (
    <section className="mt-4 rounded-3xl bg-orange-50 ring-1 ring-orange-100 p-4 flex items-center gap-3" aria-label="Our streetie kitchen">
      <img src={STREETIE_MEAL_PHOTO_TIGHT} alt={STREETIE_MEAL_ALT} loading="lazy" className="shrink-0 w-20 h-20 md:w-24 md:h-24 rounded-2xl object-cover" />
      <ul className="grid grid-cols-3 gap-2 flex-1">
        {STATS.map((s) => (
          <li key={s.value}>
            <p className="font-display text-base md:text-xl font-extrabold text-cocoa leading-none">{s.value}</p>
            <p className="text-[10px] md:text-xs text-cocoa/70 mt-1 leading-tight">{s.text}</p>
          </li>
        ))}
      </ul>
    </section>
  )
}
