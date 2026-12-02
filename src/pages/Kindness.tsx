import ShareButton from '../components/ShareButton'
import { pageUrl } from '../lib/share'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FiArrowLeft, FiCheck, FiLoader, FiLock } from 'react-icons/fi'
import CommunityStory from '../components/CommunityStory'
import { useAuth } from '../context/AuthContext'
import { useImpact } from '../hooks/useImpact'
const MONTHLY_GOAL = 5000
const PAW_COUNT = 12
const LIFETIME_SCALE = 50000

interface Tier {
  level: number
  label: string
  min: number
  max: number
  emoji: string
  bg: string
}

const TIERS: Tier[] = [
  { level: 1, label: 'Animal Welfare Friend', min: 0, max: 500, emoji: '🌱', bg: 'bg-green-500' },
  { level: 2, label: 'Animal Welfare Supporter', min: 501, max: 2500, emoji: '🤝', bg: 'bg-blue-500' },
  { level: 3, label: 'Animal Welfare Caregiver', min: 2501, max: 5000, emoji: '🐕', bg: 'bg-purple-500' },
  { level: 4, label: 'Animal Welfare Protector', min: 5001, max: 10000, emoji: '🛡️', bg: 'bg-indigo-500' },
  { level: 5, label: 'Animal Welfare Guardian', min: 10001, max: 20000, emoji: '🦅', bg: 'bg-rose-500' },
  { level: 6, label: 'Animal Welfare Champion', min: 20001, max: 30000, emoji: '🏆', bg: 'bg-amber-500' },
]

function tierFor(total: number) {
  return TIERS.findLast((t) => total >= t.min) ?? TIERS[0]
}
function nextTier(total: number) {
  return TIERS.find((t) => total < t.min) ?? null
}

function Gauge({ percent, id = 'gaugeGrad' }: { percent: number; id?: string }) {
  const p = Math.min(100, Math.max(0, percent))
  return (
    <svg viewBox="0 0 200 112" className="w-full max-w-[240px] mx-auto">
      <defs>
        <linearGradient id={id} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#f48229" />
          <stop offset="50%" stopColor="#eab308" />
          <stop offset="100%" stopColor="#22c55e" />
        </linearGradient>
      </defs>
      <path d="M 15,100 A 85,85 0 0 1 185,100" fill="none" stroke="#ece1d8" strokeWidth="16" strokeLinecap="round" />
      <path
        d="M 15,100 A 85,85 0 0 1 185,100"
        fill="none"
        stroke={`url(#${id})`}
        strokeWidth="16"
        strokeLinecap="round"
        pathLength={100}
        strokeDasharray={`${p} 100`}
        style={{ transition: 'stroke-dasharray 1.2s ease-out' }}
      />
    </svg>
  )
}

function Paw({ filled, pulsing = false, size = 20 }: { filled: boolean; pulsing?: boolean; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill={filled || pulsing ? '#f48229' : 'rgba(255,255,255,0.15)'}
      style={{
        transition: 'fill 0.35s ease',
        filter: pulsing
          ? 'drop-shadow(0 0 6px rgba(255,107,53,0.9))'
          : filled
            ? 'drop-shadow(0 1px 3px rgba(255,107,53,0.5))'
            : 'none',
      }}
    >
      <ellipse cx="32" cy="44" rx="14" ry="12" />
      <ellipse cx="14" cy="28" rx="7" ry="9" transform="rotate(-15 14 28)" />
      <ellipse cx="26" cy="22" rx="7" ry="9" transform="rotate(-5 26 22)" />
      <ellipse cx="38" cy="22" rx="7" ry="9" transform="rotate(5 38 22)" />
      <ellipse cx="50" cy="28" rx="7" ry="9" transform="rotate(15 50 28)" />
    </svg>
  )
}

function KindnessProgress({ total, currentTier }: { total: number; currentTier: Tier }) {
  const next = nextTier(total)
  const from = currentTier.min
  const to = next ? next.min - 1 : currentTier.max
  const span = Math.max(1, to - from)
  const fraction = Math.min(1, Math.max(0, (total - from) / span))
  const pawsToFill = fraction > 0 ? Math.max(1, Math.round(fraction * PAW_COUNT)) : 0
  const remaining = Math.max(0, to - total)
  const lifetimePct = Math.min(100, (total / LIFETIME_SCALE) * 100)
  const [filled, setFilled] = useState(0)
  const [dogPos, setDogPos] = useState(0)

  // Fill the paws one by one, with the dog walking along.
  useEffect(() => {
    let interval: ReturnType<typeof setInterval>
    const timeout = setTimeout(() => {
      setFilled(0)
      setDogPos(0)
      if (pawsToFill === 0) return
      let n = 0
      interval = setInterval(() => {
        n++
        setFilled(n)
        setDogPos((n / pawsToFill) * fraction * 100)
        if (n >= pawsToFill) clearInterval(interval)
      }, 90)
    }, 0)
    return () => {
      clearTimeout(timeout)
      clearInterval(interval)
    }
  }, [pawsToFill, fraction])

  return (
    <div className="rounded-3xl px-5 py-5 mb-4" style={{ background: '#3b2a22' }}>
      <p className="text-[10px] brand-label text-orange-200 text-center mb-3">Nom Nom Tails · Kindness Progress</p>
      <div className="flex justify-center mb-4">
        <div className="rounded-2xl px-5 py-2 text-center" style={{ background: '#52392d' }}>
          <p className="text-[10px] text-orange-400 font-medium mb-0.5">Current Tier</p>
          <p className="text-sm font-black text-white">{currentTier.label}</p>
        </div>
      </div>
      <div className="flex justify-between mb-2 px-1" style={{ fontSize: 10 }}>
        <span style={{ color: 'rgba(255,255,255,0.35)', fontWeight: 700 }}>₹{from.toLocaleString('en-IN')}</span>
        <span style={{ color: '#f69a50', fontWeight: 800 }}>₹{total.toLocaleString('en-IN')} · you are here</span>
        <span style={{ color: 'rgba(255,255,255,0.35)', fontWeight: 700 }}>₹{to.toLocaleString('en-IN')}</span>
      </div>
      <div
        className="relative rounded-[20px] overflow-hidden mb-3"
        style={{ height: 44, background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.07)' }}
      >
        <div
          className="absolute left-0 top-0 bottom-0 rounded-[20px]"
          style={{
            width: `${fraction * 100}%`,
            background: 'linear-gradient(90deg, rgba(255,107,53,0.45), rgba(255,140,66,0.25))',
            transition: 'width 0.09s linear',
          }}
        />
        <div className="absolute inset-0 flex items-center px-2.5" style={{ gap: 2 }}>
          {Array.from({ length: PAW_COUNT }).map((_, i) => {
            const isFilled = i < filled
            const isPulsing = i === filled && filled < pawsToFill
            const even = i % 2 === 0
            return (
              <div
                key={i}
                className="flex-1 flex justify-center items-center"
                style={{
                  marginTop: even ? 4 : -4,
                  transform: `rotate(${even ? -18 : 18}deg)`,
                  opacity: isFilled || isPulsing ? 1 : 0.2,
                  transition: `opacity 0.3s ease ${i * 0.06}s`,
                  animation: isPulsing ? 'pawPulse 1s ease-in-out infinite' : 'none',
                }}
              >
                <Paw filled={isFilled} pulsing={isPulsing} size={18} />
              </div>
            )
          })}
        </div>
        {pawsToFill > 0 && (
          <div
            className="absolute top-1/2 -translate-y-1/2 text-lg z-10 pointer-events-none"
            style={{
              left: `clamp(0px, calc(${Math.min(dogPos, fraction * 100)}% - 10px), calc(100% - 24px))`,
              transition: 'left 0.09s linear',
            }}
          >
            🐕
          </div>
        )}
      </div>
      <style>{'@keyframes pawPulse{0%,100%{transform:scale(1);opacity:.9}50%{transform:scale(1.35);opacity:1}}'}</style>
      <p className="text-center mb-5" style={{ fontSize: 11, color: 'rgba(255,255,255,0.35)', lineHeight: 1.5 }}>
        {next ? (
          <>
            ₹<strong style={{ color: '#f69a50' }}>{remaining.toLocaleString('en-IN')} more</strong> to become an{' '}
            <strong style={{ color: '#f69a50' }}>{next.label}</strong> 🐾
          </>
        ) : (
          <strong style={{ color: '#4ade80' }}>🎉 Maximum tier reached!</strong>
        )}
      </p>
      <div className="relative h-3 rounded-full mb-1" style={{ background: '#52392d' }}>
        <div
          className="absolute left-0 top-0 h-full rounded-full"
          style={{ width: `${lifetimePct}%`, background: 'linear-gradient(90deg, #b3560f, #f48229)', transition: 'width 1s ease-out' }}
        />
        <div
          className="absolute top-1/2 -translate-y-1/2 w-5 h-5 rounded-full border-2 border-orange-500 bg-white shadow-md"
          style={{ left: `clamp(0px, calc(${lifetimePct}% - 10px), calc(100% - 20px))`, transition: 'left 1s ease-out' }}
        />
      </div>
      <div className="flex justify-between text-[10px] text-gray-500 mt-2">
        <span>₹0</span>
        <span className="text-gray-300 font-medium">Total donated: ₹{total.toLocaleString('en-IN')}</span>
        <span>₹{LIFETIME_SCALE.toLocaleString('en-IN')}</span>
      </div>
    </div>
  )
}

function KindnessJourney({ total }: { total: number }) {
  const current = tierFor(total)
  return (
    <div className="bg-white rounded-2xl p-4 shadow-sm">
      <h3 className="font-bold text-gray-800 mb-3 flex items-center gap-2">🏆 Your Kindness Journey</h3>
      <div className="flex flex-col gap-2">
        {TIERS.map((t) => {
          const done = total > t.max
          const isCurrent = t.level === current.level
          const locked = !done && !isCurrent
          return (
            <div
              key={t.level}
              className={`flex items-center gap-3 rounded-2xl px-4 py-3 border-2 transition-all ${
                isCurrent ? 'border-orange-400 bg-orange-50' : done ? 'border-green-200 bg-green-50' : 'border-gray-100 bg-gray-50 opacity-50'
              }`}
            >
              <div
                className={`w-12 h-12 rounded-xl flex items-center justify-center text-xl flex-shrink-0 ${locked ? 'bg-gray-200' : t.bg}`}
              >
                {locked ? <FiLock size={18} className="text-gray-400" /> : t.emoji}
              </div>
              <div className="flex-1 min-w-0">
                <p
                  className={`text-[10px] font-bold tracking-widest uppercase mb-0.5 ${
                    isCurrent ? 'text-orange-700' : done ? 'text-green-600' : 'text-gray-400'
                  }`}
                >
                  Tier {t.level}
                  {isCurrent ? ' · Current' : ''}
                </p>
                <p className={`text-sm font-bold truncate ${locked ? 'text-gray-400' : 'text-gray-800'}`}>{t.label}</p>
                <p className={`text-xs mt-0.5 ${locked ? 'text-gray-300' : 'text-gray-500'}`}>
                  ₹{t.min.toLocaleString('en-IN')} – ₹{t.max.toLocaleString('en-IN')}
                </p>
              </div>
              {done && (
                <span className="flex items-center gap-1 text-xs font-bold text-green-600 bg-green-100 px-2.5 py-1 rounded-full flex-shrink-0">
                  <FiCheck size={11} strokeWidth={3} /> DONE
                </span>
              )}
              {isCurrent && (
                <span className="text-xs font-bold text-cocoa bg-orange-500 px-2.5 py-1 rounded-full flex-shrink-0">CURRENT</span>
              )}
              {locked && <span className="text-xs font-semibold text-gray-400 flex-shrink-0">LOCKED</span>}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function GuestKindness() {
  const navigate = useNavigate()
  const steps = [
    { emoji: '🛒', text: 'Place an order on Nom Nom Tails' },
    { emoji: '✦', text: '5% of your item total is donated automatically — no extra charge' },
    { emoji: '🐕', text: 'Funds help feed community dogs' },
    { emoji: '🍲', text: 'Add ₹15 at checkout to feed one community dog a fresh meal' },
    { emoji: '📊', text: 'Track your personal impact and climb the kindness tiers' },
  ]
  return (
    <div className="flex flex-col gap-4">
      <div className="bg-gradient-to-br from-orange-50 to-amber-50 rounded-3xl px-5 pt-5 pb-4 text-center shadow-sm">
        <p className="text-3xl mb-2 animate-float">🐾</p>
        <h2 className="text-lg font-black text-gray-900 mb-1">Community Kindness Meter</h2>
        <p className="text-xs text-gray-500 mb-4">5% of every order helps feed community dogs.</p>
        <p className="text-2xl font-black text-gray-900">₹{MONTHLY_GOAL.toLocaleString('en-IN')}</p>
        <p className="text-xs font-bold text-orange-700 tracking-widest uppercase mt-0.5 mb-1">Monthly feeding goal</p>
        <p className="text-xs text-gray-500">Sign in to see how much your orders have raised.</p>
      </div>
      <div className="bg-white rounded-2xl p-4 shadow-sm">
        <p className="text-xs font-bold text-gray-500 tracking-widest uppercase mb-3">How It Works</p>
        <div className="flex flex-col gap-3">
          {steps.map((s) => (
            <div key={s.emoji} className="flex items-start gap-3">
              <span className="text-lg leading-none">{s.emoji}</span>
              <p className="text-sm text-gray-600 leading-snug">{s.text}</p>
            </div>
          ))}
        </div>
      </div>
      <div className="bg-white rounded-2xl p-4 shadow-sm">
        <h3 className="font-bold text-gray-800 mb-3 flex items-center gap-2">🏆 Kindness Journey Tiers</h3>
        <div className="flex flex-col gap-2">
          {TIERS.slice(0, 4).map((t) => (
            <div key={t.level} className="flex items-center gap-3 rounded-2xl px-4 py-3 border-2 border-gray-100 bg-gray-50 opacity-60">
              <div className="w-10 h-10 rounded-xl bg-gray-200 flex items-center justify-center flex-shrink-0">
                <FiLock size={14} className="text-gray-400" />
              </div>
              <div className="flex-1">
                <p className="text-[10px] font-bold tracking-widest uppercase text-gray-400">Tier {t.level}</p>
                <p className="text-sm font-bold text-gray-400">{t.label}</p>
                <p className="text-xs text-gray-300">
                  ₹{t.min.toLocaleString('en-IN')} – ₹{t.max.toLocaleString('en-IN')}
                </p>
              </div>
            </div>
          ))}
          <p className="text-xs text-center text-gray-400 pt-1">+ 2 more tiers to unlock</p>
        </div>
      </div>
      <div className="bg-orange-500 rounded-2xl p-5 text-center text-cocoa">
        <p className="font-bold mb-1">Track Your Personal Journey</p>
        <p className="text-xs text-orange-100 mb-4">Sign in to see your tier, contributions, and climb the kindness ladder.</p>
        <button onClick={() => navigate('/login')} className="w-full bg-white text-orange-700 font-bold py-3 rounded-xl text-sm">
          Sign In to See My Tier
        </button>
      </div>
    </div>
  )
}

/** Totals come from paid, non-cancelled orders only. */
function MemberKindness({ total, count }: { total: number; count: number }) {
  const { user } = useAuth()
  const goalPct = Math.min(100, Math.round((total / MONTHLY_GOAL) * 100))
  const tier = tierFor(total)
  const firstName = user?.name?.split(' ')[0] ?? 'Your'
  return (
    <div className="flex flex-col gap-4">
      <KindnessProgress total={total} currentTier={tier} />
      <div className="grid grid-cols-2 gap-3">
        {[
          { label: 'Total Raised', value: `₹${total.toLocaleString('en-IN')}`, color: 'text-orange-700' },
          { label: 'Paid Orders', value: String(count), color: 'text-amber-500' },
        ].map((s) => (
          <div key={s.label} className="bg-white rounded-2xl p-3 text-center shadow-sm">
            <p className={`text-xl font-black ${s.color}`}>{s.value}</p>
            <p className="text-xs text-gray-400 mt-0.5">{s.label}</p>
          </div>
        ))}
      </div>
      {total > 0 ? (
        <div className="bg-white rounded-2xl p-4 shadow-sm">
          <p className="text-sm text-gray-600 leading-relaxed">
            {firstName}'s kindness of <span className="font-bold text-orange-700">₹{total.toLocaleString('en-IN')}</span> (5% of every
            order plus the community dog meals you added) has helped feed community dogs.
          </p>
        </div>
      ) : (
        <div className="bg-orange-50 border border-orange-100 rounded-2xl p-4 text-center">
          <p className="text-3xl mb-2">🛒</p>
          <p className="text-sm font-bold text-gray-700 mb-1">Start your kindness journey!</p>
          <p className="text-xs text-gray-500">Place your first order — 5% helps feed community dogs.</p>
        </div>
      )}
      <KindnessJourney total={total} />
      <div className="bg-orange-50 border border-orange-100 rounded-2xl p-4">
        <div className="flex justify-between items-center text-xs mb-1.5">
          <span className="font-medium text-orange-700">Monthly Feeding Goal</span>
          <span className="font-bold text-gray-600">{goalPct}%</span>
        </div>
        <div className="w-full h-2 bg-orange-100 rounded-full overflow-hidden">
          <div className="h-full bg-orange-400 rounded-full" style={{ width: `${goalPct}%`, transition: 'width 1s ease-out' }} />
        </div>
        <p className="text-xs text-orange-700 mt-2 font-medium">
          ₹{total.toLocaleString('en-IN')} of ₹{MONTHLY_GOAL.toLocaleString('en-IN')} monthly goal
        </p>
      </div>
    </div>
  )
}

export default function Kindness() {
  const navigate = useNavigate()
  const { token } = useAuth()
  const { impact, loading } = useImpact(token)

  return (
    <div className="max-w-lg md:max-w-2xl mx-auto px-4 pb-28">
      <div className="pt-6 pb-4 flex items-center gap-3">
        <button onClick={() => navigate(-1)} className="p-2 rounded-full hover:bg-gray-100 transition-colors">
          <FiArrowLeft size={20} className="text-gray-700" />
        </button>
        <h1 className="text-xl font-bold text-gray-900 flex-1">{token ? 'My Kindness Meter' : 'Community Kindness'}</h1>
        <ShareButton
          variant="pill"
          label="Spread the word"
          share={{
            url: pageUrl('/kindness'),
            title: 'Feed community dogs with Nom Nom Tails',
            text: 'Every Nom Nom Tails order helps feed community dogs in Bengaluru 🐕 Take a look:',
          }}
        />
      </div>
      <CommunityStory className="mb-4" />
      {loading ? (
        <div className="flex items-center justify-center py-20 gap-2 text-gray-400">
          <FiLoader size={18} className="animate-spin" /> Loading your impact…
        </div>
      ) : token ? (
        <MemberKindness total={impact?.kindnessRupees ?? 0} count={impact?.paidOrders ?? 0} />
      ) : (
        <GuestKindness />
      )}
    </div>
  )
}
