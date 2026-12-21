import { GiSittingDog } from 'react-icons/gi'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { FiChevronRight, FiLock, FiShare2 } from 'react-icons/fi'
import { useAuth } from '../context/AuthContext'
import { useImpact } from '../hooks/useImpact'
import { IMPACT_BADGES, drawImpactBadge, shareImage, shareText, type ImpactBadge } from '../lib/impactBadges'

/**
 * "You've fed 12 community dogs" on the profile, with badges to share. Counts only orders that are
 * paid and not cancelled, so the number only goes up once the money has actually come in.
 */
export default function KindnessImpactCard() {
  const { token, user } = useAuth()
  const { impact, loading } = useImpact(token)
  const [sharing, setSharing] = useState<string | null>(null)

  if (loading) return <div className="h-44 rounded-2xl skeleton-shimmer mb-4" />
  if (!impact) return null

  const dogs = impact.communityDogsFed ?? 0
  const rupees = impact.kindnessRupees
  const known = impact.communityDogsFed !== null
  const earned = IMPACT_BADGES.filter((b) => b.earned({ dogs, rupees }))
  const nextBadge = IMPACT_BADGES.find((b) => !b.earned({ dogs, rupees }))
  const firstName = user?.name.split(' ')[0] ?? 'I'

  const share = async (badge?: ImpactBadge) => {
    const b = badge ?? earned[earned.length - 1]
    setSharing(b?.id ?? 'text')
    try {
      if (b) {
        const blob = await drawImpactBadge({ badge: b, dogs, rupees, name: firstName })
        if (blob) return void (await shareImage(blob, `nom-nom-tails-${b.id}.png`, shareText(dogs, rupees, b)))
      }
      const text = shareText(dogs, rupees)
      if (navigator.share) await navigator.share({ text }).catch(() => {})
      else await navigator.clipboard?.writeText(text)
    } finally {
      setSharing(null)
    }
  }

  return (
    <div className="bg-white rounded-2xl shadow-sm p-4 mb-4">
      <div className="flex items-start gap-3">
        <div className="w-14 h-14 rounded-2xl bg-orange-500 kibble flex items-center justify-center text-3xl shrink-0"><GiSittingDog size={28} className="text-white" aria-hidden /></div>
        <div className="flex-1 min-w-0">
          <p className="brand-label text-[11px] text-orange-700">Your kindness impact</p>
          {known ? (
            <p className="font-display text-xl leading-tight text-gray-900">
              {dogs > 0 ? (
                <>
                  You've fed <span className="text-orange-700">{dogs}</span> community dog{dogs === 1 ? '' : 's'}
                </>
              ) : (
                'Feed your first community dog'
              )}
            </p>
          ) : (
            <p className="font-display text-xl leading-tight text-gray-900">₹{rupees.toLocaleString('en-IN')} raised to feed community dogs</p>
          )}
          <p className="text-xs text-gray-500 mt-0.5">
            {known && rupees > 0 ? `₹${rupees.toLocaleString('en-IN')} raised to feed community dogs · ` : ''}
            {impact.paidOrders} paid order{impact.paidOrders === 1 ? '' : 's'}
          </p>
        </div>
        {earned.length > 0 && (
          <button
            onClick={() => share()}
            disabled={!!sharing}
            className="shrink-0 p-2.5 rounded-full bg-orange-50 text-orange-700 hover:bg-orange-100"
            aria-label="Share my impact"
          >
            {sharing ? <span className="loading loading-spinner loading-xs" /> : <FiShare2 size={16} />}
          </button>
        )}
      </div>

      <div className="flex gap-2 overflow-x-auto scrollbar-hide -mx-4 px-4 mt-4 pb-1">
        {IMPACT_BADGES.map((b) => {
          const got = b.earned({ dogs, rupees })
          return (
            <button
              key={b.id}
              disabled={!got || !!sharing}
              onClick={() => share(b)}
              title={got ? `Share your ${b.title} badge` : b.goal}
              className={`shrink-0 w-[88px] rounded-2xl px-2 py-3 text-center border transition-transform ${
                got ? 'bg-orange-50 border-orange-200 hover:-translate-y-0.5' : 'bg-gray-50 border-gray-100'
              }`}
            >
              <span className={`mx-auto w-11 h-11 rounded-full flex items-center justify-center text-2xl ${got ? 'bg-cocoa' : 'bg-gray-200'}`}>
                {got ? b.emoji : <FiLock size={16} className="text-gray-400" />}
              </span>
              <span className={`block text-[11px] font-bold mt-1.5 leading-tight ${got ? 'text-gray-800' : 'text-gray-400'}`}>{b.title}</span>
              <span className={`block text-[10px] leading-tight mt-0.5 ${got ? 'text-orange-700' : 'text-gray-300'}`}>
                {got ? 'Tap to share' : b.goal}
              </span>
            </button>
          )
        })}
      </div>

      <div className="flex items-center justify-between mt-3 text-xs">
        <span className="text-gray-400">
          {nextBadge ? `Next: ${nextBadge.goal.toLowerCase()}` : 'Every badge earned. Thank you.'}
          {' · counts once an order is paid'}
        </span>
        <Link to="/kindness" className="font-semibold text-orange-700 flex items-center shrink-0">
          Meter <FiChevronRight size={13} />
        </Link>
      </div>
    </div>
  )
}
