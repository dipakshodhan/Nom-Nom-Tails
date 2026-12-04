import { Link } from 'react-router-dom'
import { FiArrowRight, FiTruck } from 'react-icons/fi'
import { GiCookingPot, GiPawHeart } from 'react-icons/gi'
import { CountUp, useCommunityMeal } from './MealsTicker'

/**
 * Our promises on home. The big one first: 5% of every order feeds community dogs, with the live count
 * of streetie meals served and a link to the kindness page. Fresh cooking and doorstep delivery sit under it.
 */
export default function FivePercentPromise({ className = '' }: { className?: string }) {
  const offer = useCommunityMeal()
  const served = offer?.mealsServed ?? 0
  return (
    <section className={`stagger ${className}`} style={{ '--i': 3 } as React.CSSProperties} aria-label="Our promises">
      <Link
        to="/kindness"
        className="lift group relative flex items-center gap-4 md:gap-6 overflow-hidden rounded-3xl bg-gradient-to-br from-orange-500 to-orange-400 text-cocoa p-4 md:p-6 shadow-lg shadow-orange-200"
      >
        <GiPawHeart className="absolute -right-6 -bottom-8 text-white/20 rotate-[-14deg]" size={150} aria-hidden />
        <p className="relative font-display font-extrabold leading-none text-white text-[4.25rem] md:text-[6rem] tracking-tight drop-shadow-[0_3px_0_rgba(59,42,34,0.25)]">
          5<span className="text-[0.6em] align-top">%</span>
        </p>
        <div className="relative min-w-0 flex-1">
          <p className="font-display text-lg md:text-2xl font-extrabold leading-tight">of every order feeds community dogs</p>
          {served > 0 ? (
            <p className="mt-1 text-xs md:text-sm font-semibold text-cocoa/80">
              <b className="text-cocoa text-sm md:text-base">
                <CountUp value={served} />
              </b>{' '}
              streetie meals served so far
            </p>
          ) : (
            <p className="mt-1 text-xs md:text-sm font-semibold text-cocoa/80">Every order. No extra cost to you.</p>
          )}
          <span className="mt-2 inline-flex items-center gap-1 text-xs md:text-sm font-extrabold text-white transition-[gap] group-hover:gap-2">
            See your kindness <FiArrowRight size={14} />
          </span>
        </div>
      </Link>
      <ul className="grid grid-cols-2 gap-2 md:gap-3 mt-2 md:mt-3">
        {[
          { icon: <GiCookingPot size={18} />, text: 'Home made, cooked fresh daily' },
          { icon: <FiTruck size={16} />, text: 'Delivered to your doorstep' },
        ].map((p) => (
          <li key={p.text} className="flex items-center gap-2 rounded-2xl bg-white ring-1 ring-orange-100 px-3 py-2.5">
            <span className="shrink-0 w-8 h-8 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center" aria-hidden>
              {p.icon}
            </span>
            <span className="text-[11px] md:text-sm font-bold leading-tight text-cocoa">{p.text}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
