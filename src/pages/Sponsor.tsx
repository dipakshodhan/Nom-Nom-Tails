import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { FaWhatsapp } from 'react-icons/fa'
import { FiArrowLeft, FiFileText } from 'react-icons/fi'
import PayOnlineButton from '../components/PayOnlineButton'
import Puppy from '../components/Puppy'
import { STREETIE_MEAL_ALT, STREETIE_MEAL_PHOTO_TIGHT } from '../lib/streetieMeal'
import ShareButton from '../components/ShareButton'
import { COMMUNITY_MEAL_RUPEES } from '../components/CommunityStory'
import { useAuth } from '../context/AuthContext'
import { OrdersApi, SponsorshipsApi } from '../lib/api'
import { toRupees } from '../lib/money'
import { pawBurst, pawConfetti } from '../lib/pawFx'
import { pageUrl } from '../lib/share'
import { WHATSAPP_NUMBER } from '../lib/serviceability'
import type { CommunityMealOffer, Order } from '../types'
import MealsTicker from '../components/MealsTicker'

const ordersApi = new OrdersApi()
const sponsorshipsApi = new SponsorshipsApi()

const MAX_MEALS = 500

/** Quick picks, each with a little picture of what it means. */
const QUICK_PICKS = [
  { meals: 5, note: 'a street corner' },
  { meals: 10, note: 'a hungry pack' },
  { meals: 30, note: 'a week of bowls' },
  { meals: 100, note: 'a whole colony' },
]

const STEPS = [
  { emoji: '🍲', title: 'You sponsor', text: 'Pick meals and pay.' },
  { emoji: '🛵', title: 'We cook', text: 'Fresh, then off to our feeders.' },
  { emoji: '🐕', title: 'They feed', text: 'Streeties get a full bowl.' },
]

/** What a share of this page says (WhatsApp, Instagram, copy link...). */
const SHARE = {
  url: pageUrl('/sponsor'),
  title: 'Sponsor meals for streeties',
  text: `₹${COMMUNITY_MEAL_RUPEES} feeds a streetie a fresh meal 🐾 Nom Nom Tails sends them to 100+ volunteer feeders across North Bengaluru. Sponsor a few with me:`,
}

const whatsappLink = (meals: number, ref?: string) =>
  `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(
    `Hi! I'd like to sponsor ${meals} meal${meals === 1 ? '' : 's'} for streeties${ref ? ` (#${ref})` : ''}.`,
  )}`

const clamp = (n: number) => Math.max(1, Math.min(MAX_MEALS, Math.round(n) || 1))
const inr = (n: number) => n.toLocaleString('en-IN')

/**
 * Sponsor meals for streeties with no food order: pick a number of meals, pay (Pay online when it's
 * switched on, otherwise the WhatsApp invoice), done. Counts on the kindness meter once paid.
 * The bowl fills up and more pups line up as the meals go up.
 */
export default function Sponsor() {
  const { token } = useAuth()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [offer, setOffer] = useState<CommunityMealOffer | null>(null)
  const [meals, setMealsState] = useState(() => clamp(Number(params.get('meals')) || 10))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [placed, setPlaced] = useState<Order | null>(null)
  const [mine, setMine] = useState<Order[]>([])
  const bowlRef = useRef<HTMLDivElement>(null)

  const price = offer?.price ?? COMMUNITY_MEAL_RUPEES * 100
  const total = toRupees(price) * meals

  const setMeals = (n: number, from?: Element | null) => {
    const v = clamp(n)
    if (v > meals) pawBurst(from ?? bowlRef.current)
    setMealsState(v)
    setParams({ meals: String(v) }, { replace: true })
  }

  const loadMine = useCallback(() => {
    if (token) sponsorshipsApi.listMine(token).then(setMine).catch(() => {})
  }, [token])

  useEffect(() => {
    ordersApi.communityMeal().then(setOffer).catch(() => setOffer({ enabled: true, price: COMMUNITY_MEAL_RUPEES * 100 }))
  }, [])
  useEffect(loadMine, [loadMine])

  const sponsor = async () => {
    if (!token) {
      navigate('/login', { state: { from: `/sponsor?meals=${meals}` } })
      return
    }
    setBusy(true)
    setError('')
    try {
      const s = await sponsorshipsApi.create(token, meals)
      setPlaced(s)
      pawConfetti()
      loadMine()
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  const paused = offer?.enabled === false
  const showBar = !placed && !paused

  return (
    <div className={`min-h-screen bg-[#fff6ee] ${showBar ? 'pb-36' : 'pb-12'}`}>
      <Hero price={toRupees(price)} />

      <div className="max-w-lg mx-auto px-4 -mt-6 relative space-y-4">
        {placed ? (
          <ThankYou order={placed} onPaid={loadMine} onAgain={() => setPlaced(null)} />
        ) : paused ? (
          <section className="bg-white rounded-3xl shadow-sm p-5 text-center">
            <p className="text-sm text-gray-700">Online sponsoring is paused right now. Message us and we'll set it up.</p>
            <WhatsAppButton href={whatsappLink(meals)} className="mt-3" />
          </section>
        ) : (
          <section aria-labelledby="pick-meals" className="bg-white rounded-3xl shadow-[0_18px_40px_-24px_rgb(59_42_34/0.45)] p-5">
            <h2 id="pick-meals" className="sr-only">How many meals?</h2>
            <div ref={bowlRef}>
              <FoodBowl meals={meals} />
            </div>
            <PupRow meals={meals} />

            <div className="flex items-center justify-center gap-4 mt-4" role="group" aria-label="Number of meals">
              <button
                type="button"
                onClick={() => setMeals(meals - 1)}
                disabled={meals <= 1}
                className="w-12 h-12 rounded-full border-2 border-orange-200 text-orange-700 text-2xl font-black disabled:opacity-30 active:scale-90 transition-transform"
                aria-label="One meal less"
              >
                −
              </button>
              <label className="text-center">
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={MAX_MEALS}
                  value={meals}
                  onChange={(e) => setMeals(Number(e.target.value))}
                  className="w-24 text-center font-display text-5xl font-extrabold text-cocoa bg-transparent outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
                  aria-label="Meals"
                />
                <span className="block text-[11px] font-bold tracking-[0.18em] uppercase text-orange-700 -mt-1">meal{meals === 1 ? '' : 's'}</span>
              </label>
              <button
                type="button"
                onClick={(e) => setMeals(meals + 1, e.currentTarget)}
                disabled={meals >= MAX_MEALS}
                className="w-12 h-12 rounded-full bg-orange-500 text-white text-2xl font-black shadow-md shadow-orange-500/30 disabled:opacity-30 active:scale-90 transition-transform"
                aria-label="One meal more"
              >
                +
              </button>
            </div>

            <div className="grid grid-cols-4 gap-2 mt-5">
              {QUICK_PICKS.map((q) => {
                const on = meals === q.meals
                return (
                  <button
                    key={q.meals}
                    type="button"
                    onClick={(e) => setMeals(q.meals, e.currentTarget)}
                    aria-pressed={on}
                    className={`rounded-2xl px-1 py-2.5 border-2 transition-all active:scale-95 ${
                      on ? 'bg-cocoa border-cocoa text-white -translate-y-0.5 shadow-lg shadow-cocoa/20' : 'bg-orange-50/60 border-orange-100 text-cocoa hover:border-orange-300'
                    }`}
                  >
                    <span className="block font-display text-xl font-extrabold leading-none">{q.meals}</span>
                    <span className={`block text-[10px] leading-tight mt-1 ${on ? 'text-orange-200' : 'text-cocoa/60'}`}>{q.note}</span>
                  </button>
                )
              })}
            </div>
            {error && <p className="text-sm text-red-600 text-center mt-3">{error}</p>}
          </section>
        )}

        <HowItWorks />
        <FeederStory />

        {mine.length > 0 && <MySponsorships list={mine} onPaid={loadMine} />}

        {!placed && (
          <div className="flex items-center justify-center gap-4 pt-1">
            <ShareButton share={SHARE} variant="pill" label="Share with friends" />
            {!paused && (
              <a href={whatsappLink(meals)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-xs font-semibold text-cocoa/60 hover:text-green-700">
                <FaWhatsapp size={14} /> Sponsor on WhatsApp
              </a>
            )}
          </div>
        )}
      </div>

      {showBar && (
        <div className="fixed inset-x-0 bottom-0 z-20 bg-white/90 backdrop-blur-lg border-t border-orange-100" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
          <div className="max-w-lg mx-auto px-4 py-3 flex items-center gap-3">
            <div className="min-w-0">
              <p className="font-display text-2xl font-extrabold text-cocoa leading-none" aria-live="polite">₹{inr(total)}</p>
              <p className="text-[11px] text-cocoa/60 mt-0.5">{inr(meals)} × ₹{toRupees(price)} · GST incl.</p>
            </div>
            <button
              type="button"
              onClick={sponsor}
              disabled={busy || !offer}
              className="flex-1 flex items-center justify-center gap-2 bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white font-bold py-3.5 rounded-2xl shadow-lg shadow-orange-500/30 active:scale-[0.98] transition-transform"
            >
              {busy ? <span className="loading loading-spinner loading-xs" /> : <span aria-hidden>🐾</span>}
              {token ? `Feed ${inr(meals)} streetie${meals === 1 ? '' : 's'}` : 'Log in to sponsor'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function Hero({ price }: { price: number }) {
  const navigate = useNavigate()
  return (
    <header className="relative overflow-hidden bg-cocoa text-white rounded-b-[2.5rem]" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 1rem)' }}>
      {/* Paw trail wandering across the hero */}
      <svg className="absolute inset-0 w-full h-full opacity-[0.08]" aria-hidden>
        <defs>
          <pattern id="paws" width="72" height="72" patternUnits="userSpaceOnUse" patternTransform="rotate(-18)">
            <g fill="#fff">
              <ellipse cx="18" cy="24" rx="7" ry="6" />
              <circle cx="10" cy="14" r="3" />
              <circle cx="16" cy="10" r="3" />
              <circle cx="22" cy="10" r="3" />
              <circle cx="27" cy="15" r="3" />
            </g>
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#paws)" />
      </svg>
      <div className="relative max-w-lg mx-auto px-4 pb-12">
        <div className="flex items-center justify-between">
          <button
            onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/kindness'))}
            className="p-2 -ml-2 rounded-full hover:bg-white/10 transition-colors"
            aria-label="Back"
          >
            <FiArrowLeft size={20} />
          </button>
          <ShareButton share={SHARE} variant="pill" label="Share" className="!bg-white/10 !border-white/20 !text-white hover:!bg-white/20 !shadow-none" />
        </div>
        <div className="flex items-end gap-2 mt-2">
          <div className="flex-1 min-w-0 pb-2">
            <p className="font-label text-[11px] font-semibold tracking-[0.2em] uppercase text-orange-400">Sponsor a meal</p>
            <h1 className="font-display text-[2rem] leading-[1.05] font-extrabold mt-1">
              Fill a bowl
              <br />
              for a <span className="text-orange-400">streetie</span>
            </h1>
            <p className="text-sm text-white/75 mt-2">
              <b className="text-white">₹{price}</b> a meal, GST included. No food order needed.
            </p>
            <MealsTicker variant="dark" className="mt-3 !py-2" />
          </div>
          <div className="relative shrink-0 -mb-2">
            <span className="absolute inset-x-2 -bottom-1 h-4 rounded-full bg-black/30 blur-sm" aria-hidden />
            <img
              src={STREETIE_MEAL_PHOTO_TIGHT}
              alt={STREETIE_MEAL_ALT}
              className="relative w-[128px] h-[128px] rounded-full object-cover ring-4 ring-orange-500 shadow-xl shadow-black/30"
            />
            <span className="absolute -top-1 -left-2 rotate-[-10deg] rounded-full bg-orange-500 text-cocoa text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 shadow">
              Real meal
            </span>
          </div>
        </div>
      </div>
    </header>
  )
}

/** A bowl that fills with food as meals go up (fuller sooner, then slowly to the brim). */
function FoodBowl({ meals }: { meals: number }) {
  const fill = Math.min(1, Math.log10(meals + 1) / Math.log10(101))
  // The food heap rises from inside the bowl to a mound well above the rim when full.
  const lift = 6 + (1 - fill) * 40
  const kibble = [
    [58, 52], [76, 40], [94, 33], [112, 34], [130, 41], [146, 52], [68, 60], [86, 50], [104, 44], [122, 50], [140, 62], [96, 58], [114, 62], [78, 68], [130, 70],
  ]
  return (
    <div className="relative mx-auto w-full max-w-[260px]" aria-hidden>
      <svg viewBox="0 20 200 110" className="w-full h-auto overflow-visible">
        <defs>
          <clipPath id="bowl-inside">
            <path d="M26 74 Q100 82 174 74 L174 0 L26 0 Z M26 74 Q34 120 100 120 Q166 120 174 74 Z" />
          </clipPath>
        </defs>
        {/* Little hearts rise once the bowl is quite full */}
        {fill > 0.55 && (
          <g className="animate-float">
            <text x="22" y="44" fontSize="14">💛</text>
            <text x="164" y="38" fontSize="12">🧡</text>
          </g>
        )}
        <g clipPath="url(#bowl-inside)">
          <g style={{ transform: `translateY(${lift}px)`, transition: 'transform 600ms var(--ease-spring)' }}>
            <path d="M30 74 Q46 36 100 24 Q154 36 170 74 L180 160 L20 160 Z" fill="#d98a43" />
            <path d="M44 60 Q70 34 100 30 Q130 34 156 60" fill="none" stroke="#f6c58d" strokeWidth="4" strokeLinecap="round" opacity="0.7" />
            {kibble.map(([x, y], i) => (
              <ellipse key={i} cx={x} cy={y} rx="5" ry="3.6" fill={i % 3 === 0 ? '#b3560f' : i % 3 === 1 ? '#8a3f0c' : '#fff1de'} transform={`rotate(${(i * 37) % 60 - 30} ${x} ${y})`} />
            ))}
          </g>
        </g>
        {/* Bowl */}
        <path d="M18 74 Q22 124 100 124 Q178 124 182 74 Z" fill="#f48229" />
        <path d="M18 74 Q100 86 182 74" fill="none" stroke="#3b2a22" strokeWidth="5" strokeLinecap="round" />
        <path d="M40 96 Q100 112 160 96" fill="none" stroke="#fff6ee" strokeWidth="3" strokeLinecap="round" opacity="0.5" />
        <text x="100" y="114" textAnchor="middle" fontSize="11" fontWeight="800" fill="#fff6ee" letterSpacing="2">STREETIES</text>
      </svg>
    </div>
  )
}

/** A row of streetie faces, one lit up for every meal (up to 10, then "+ more"). */
function PupRow({ meals }: { meals: number }) {
  const shown = Math.min(10, meals)
  return (
    <p className="mt-2 text-center">
      <span className="inline-flex flex-wrap justify-center gap-0.5 text-lg" aria-hidden>
        {Array.from({ length: shown }, (_, i) => (
          <span key={`${meals > 10 ? 'm' : meals}-${i}`} className="animate-pop" style={{ animationDelay: `${i * 30}ms` }}>
            🐶
          </span>
        ))}
        {meals > 10 && <span className="text-xs font-bold text-orange-700 self-center ml-1">+{inr(meals - 10)}</span>}
      </span>
      <span className="block text-sm font-semibold text-cocoa mt-1">
        {inr(meals)} streetie{meals === 1 ? '' : 's'} get{meals === 1 ? 's' : ''} a fresh meal
      </span>
    </p>
  )
}

function HowItWorks() {
  return (
    <section aria-labelledby="how-it-works" className="bg-white rounded-3xl shadow-sm p-5">
      <h2 id="how-it-works" className="font-display text-lg font-extrabold text-cocoa mb-3">How it works</h2>
      <ol className="relative grid grid-cols-3 gap-2">
        {/* Dashed paw path joining the steps */}
        <span className="absolute left-[16%] right-[16%] top-7 border-t-2 border-dashed border-orange-200" aria-hidden />
        {STEPS.map((s, i) => (
          <li key={s.title} className="relative text-center">
            <span className="mx-auto w-14 h-14 rounded-2xl bg-orange-50 ring-4 ring-white flex items-center justify-center text-2xl">{s.emoji}</span>
            <span className="absolute -top-1 left-1/2 ml-4 w-5 h-5 rounded-full bg-cocoa text-white text-[10px] font-black flex items-center justify-center">{i + 1}</span>
            <p className="text-sm font-bold text-cocoa mt-2">{s.title}</p>
            <p className="text-[11px] text-cocoa/65 leading-snug mt-0.5">{s.text}</p>
          </li>
        ))}
      </ol>
    </section>
  )
}

function FeederStory() {
  return (
    <section aria-labelledby="feeders" className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-orange-500 to-orange-400 text-cocoa p-5">
      <span className="absolute -right-6 -bottom-8 text-[7rem] leading-none opacity-20 rotate-12 select-none" aria-hidden>
        🐾
      </span>
      <img
        src={STREETIE_MEAL_PHOTO_TIGHT}
        alt={STREETIE_MEAL_ALT}
        loading="lazy"
        className="float-right ml-3 mb-1 w-24 h-24 rounded-2xl object-cover ring-4 ring-white/60 rotate-3 shadow-lg"
      />
      <p className="font-label text-[11px] font-semibold tracking-[0.2em] uppercase text-cocoa/70">Who feeds them</p>
      <h2 id="feeders" className="font-display text-xl font-extrabold leading-tight mt-0.5">100+ volunteer feeders</h2>
      <p className="text-sm text-cocoa/85 mt-1.5 max-w-[30ch]">
        Across North Bengaluru, they feed streeties every day, often from their own pocket. Your meals help them keep going.
      </p>
      <div className="flex gap-2 mt-3">
        <span className="rounded-full bg-white/70 px-3 py-1 text-xs font-bold">1,000+ meals a day</span>
        <span className="rounded-full bg-white/70 px-3 py-1 text-xs font-bold">North Bengaluru</span>
      </div>
    </section>
  )
}

function WhatsAppButton({ href, className = '' }: { href: string; className?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`flex items-center justify-center gap-2 bg-green-600 hover:bg-green-700 text-white font-bold py-3 rounded-xl text-sm transition-colors ${className}`}
    >
      <FaWhatsapp size={17} /> Message us on WhatsApp
    </a>
  )
}

function ThankYou({ order, onPaid, onAgain }: { order: Order; onPaid: () => void; onAgain: () => void }) {
  const count = order.communityMeals?.count ?? 0
  const amount = order.settlement?.totalAmount ?? 0
  const ref = order.id.slice(-6).toUpperCase()
  return (
    <section className="bg-white rounded-3xl shadow-[0_18px_40px_-24px_rgb(59_42_34/0.45)] p-5 text-center">
      <Puppy size={110} excited title="A very happy streetie" className="mx-auto" />
      <h2 className="font-display text-2xl font-extrabold text-cocoa mt-1">Thank you!</h2>
      <p className="text-sm text-cocoa/75 mt-1">
        {inr(count)} streetie meal{count === 1 ? '' : 's'} · ₹{inr(toRupees(amount))}
      </p>
      <MealsTicker variant="inline" className="mt-2" />
      <p className="text-xs text-cocoa/60 mt-3">Pay to finish. We'll also WhatsApp you the invoice to pay by UPI.</p>
      <PayOnlineButton kind="order" id={order.id} amount={amount} onPaid={onPaid} className="mt-3" />
      <a href={whatsappLink(count, ref)} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-1.5 text-xs font-semibold text-green-700 mt-3">
        <FaWhatsapp size={14} /> Ask for the invoice on WhatsApp
      </a>
      <ShareButton
        share={SHARE}
        variant="row"
        label="Ask friends to sponsor too"
        className="mt-4 w-full flex items-center justify-center gap-2 bg-orange-50 text-orange-700 font-bold rounded-2xl py-3 text-sm"
      />
      <div className="flex gap-2 mt-2">
        <button type="button" onClick={onAgain} className="flex-1 border-2 border-orange-200 text-orange-700 font-bold rounded-2xl py-2.5 text-sm">
          Sponsor more
        </button>
        <Link to="/kindness" className="flex-1 flex items-center justify-center bg-cocoa text-white font-bold rounded-2xl py-2.5 text-sm">
          Kindness meter
        </Link>
      </div>
    </section>
  )
}

const STATUS: Record<string, [string, string]> = {
  PENDING: ['Awaiting payment', 'bg-amber-100 text-amber-800'],
  DELIVERED: ['Done · thank you', 'bg-green-100 text-green-800'],
  CANCELLED: ['Cancelled', 'bg-gray-100 text-gray-600'],
}

function MySponsorships({ list, onPaid }: { list: Order[]; onPaid: () => void }) {
  return (
    <section aria-labelledby="my-sponsorships" className="bg-white rounded-3xl shadow-sm p-5">
      <h2 id="my-sponsorships" className="font-display text-lg font-extrabold text-cocoa mb-1">Your sponsorships</h2>
      <ul className="divide-y divide-orange-50">
        {list.map((s) => {
          const [label, cls] = STATUS[s.status] ?? STATUS.DELIVERED
          const total = s.settlement?.totalAmount ?? 0
          const due = Math.max(0, total - (s.settlement?.paidAmount ?? 0))
          return (
            <li key={s.id} className="py-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <span className="w-10 h-10 rounded-xl bg-orange-50 flex items-center justify-center text-lg" aria-hidden>
                    🍲
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-cocoa">
                      {inr(s.communityMeals?.count ?? 0)} meals · ₹{inr(toRupees(total))}
                    </p>
                    <p className="text-xs text-cocoa/55">{new Date(s.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
                  </div>
                </div>
                <span className={`text-[11px] font-bold px-2 py-1 rounded-full ${cls}`}>{label}</span>
              </div>
              {s.invoice && (
                <a href={s.invoice.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-orange-700 mt-1.5 ml-[3.25rem]">
                  <FiFileText size={12} /> Invoice {s.invoice.number}
                </a>
              )}
              {s.status === 'PENDING' && due > 0 && <PayOnlineButton kind="order" id={s.id} amount={due} onPaid={onPaid} className="mt-2" />}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

