import { Link } from 'react-router-dom'
import { FiArrowRight } from 'react-icons/fi'
import { STREETIE_MEAL_ALT, STREETIE_MEAL_PHOTO_TIGHT } from '../lib/streetieMeal'
import { COMMUNITY_MEAL_RUPEES } from './CommunityStory'
import { CountUp, useCommunityMeal } from './MealsTicker'
import { toRupees } from '../lib/money'

/**
 * The big "Sponsor meals" banner on home, right under the two home cards: a wagging puppy with an
 * empty bowl, the ₹15 price, how many streetie meals have been served so far, and a pulsing
 * button to /sponsor. Hidden while sponsoring is switched off in admin.
 */
export default function SponsorBanner({ className = '' }: { className?: string }) {
  const offer = useCommunityMeal()

  if (offer?.enabled === false) return null
  const price = offer ? toRupees(offer.price) : COMMUNITY_MEAL_RUPEES
  const fed = offer?.mealsServed ?? 0

  return (
    <Link
      to="/sponsor"
      className={`stagger lift group relative block overflow-hidden rounded-3xl bg-cocoa text-white p-4 sm:p-5 md:p-7 shadow-lg shadow-cocoa/20 ${className}`}
      style={{ '--i': 2 } as React.CSSProperties}
      aria-label={`Sponsor meals for streeties, ₹${price} a meal`}
    >
      {/* Soft orange glow and a paw-print pattern */}
      <span className="absolute -right-16 -top-16 w-56 h-56 rounded-full bg-orange-500/30 blur-2xl" aria-hidden />
      <svg className="absolute inset-0 w-full h-full opacity-[0.07]" aria-hidden>
        <defs>
          <pattern id="sponsor-paws" width="64" height="64" patternUnits="userSpaceOnUse" patternTransform="rotate(-18)">
            <g fill="#fff">
              <ellipse cx="16" cy="22" rx="6" ry="5" />
              <circle cx="9" cy="13" r="2.6" />
              <circle cx="14" cy="9" r="2.6" />
              <circle cx="20" cy="9" r="2.6" />
              <circle cx="24" cy="13" r="2.6" />
            </g>
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#sponsor-paws)" />
      </svg>

      <div className="relative flex items-center gap-3 md:gap-6">
        <div className="flex-1 min-w-0">
          <p className="inline-flex items-center gap-1.5 rounded-full bg-orange-500 text-cocoa text-[10px] sm:text-[11px] font-extrabold tracking-[0.14em] uppercase px-2.5 py-1">
            <span className="relative flex w-2 h-2" aria-hidden>
              <span className="absolute inset-0 rounded-full bg-white animate-ping" />
              <span className="relative w-2 h-2 rounded-full bg-white" />
            </span>
            Sponsor a meal
          </p>
          <h2 className="font-display text-[1.4rem] sm:text-3xl md:text-4xl font-extrabold leading-[1.05] mt-1.5">
            <span className="text-orange-400">₹{price}</span> feeds
            <br className="sm:hidden" /> a streetie today
          </h2>
          <p className="text-xs sm:text-sm text-white/75 mt-1 max-w-[30ch]">
            {fed > 0 ? (
              <>
                <b className="text-white">
                  <CountUp value={fed} />
                </b>{' '}
                streetie meals served so far
              </>
            ) : (
              'Goes to 100+ volunteer feeders'
            )}
          </p>
          <span className="relative mt-2.5 inline-flex">
            <span className="absolute inset-0 rounded-full bg-orange-500 animate-ping opacity-40" aria-hidden />
            <span className="relative inline-flex items-center gap-1.5 rounded-full bg-orange-500 text-cocoa font-extrabold text-sm px-4 py-2.5 shadow-lg shadow-orange-500/30 transition-[gap] group-hover:gap-2.5">
              Sponsor meals <FiArrowRight size={15} />
            </span>
          </span>
        </div>

        {/* The real streetie meal */}
        <div className="relative shrink-0 w-[118px] sm:w-[150px] md:w-[190px]">
          <span className="absolute -top-1 right-0 z-10 text-lg animate-float" aria-hidden>💛</span>
          <img
            src={STREETIE_MEAL_PHOTO_TIGHT}
            alt={STREETIE_MEAL_ALT}
            loading="lazy"
            className="w-full aspect-square rounded-full object-cover ring-4 ring-orange-500/80 shadow-xl shadow-black/30 transition-transform duration-500 group-hover:scale-105 group-hover:-rotate-3"
          />
          <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-white text-cocoa text-[10px] font-extrabold tracking-wider uppercase px-2.5 py-0.5 shadow">
            Rice + chicken
          </span>
        </div>
      </div>
    </Link>
  )
}
