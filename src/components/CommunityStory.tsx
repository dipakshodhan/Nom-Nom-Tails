import { Link } from 'react-router-dom'
import { GiPawHeart } from 'react-icons/gi'
import { STREETIE_MEAL_ALT, STREETIE_MEAL_PHOTO } from '../lib/streetieMeal'

/** Price of one community dog meal shown in the story. Checkout reads the live price from the API. */
export const COMMUNITY_MEAL_RUPEES = 15

export const STATS = [
  { value: '12,000+ kg', text: 'food cooked a month' },
  { value: '100+', text: 'feeders supported' },
  { value: '1,000+', text: 'streetie meals a day' },
]

/**
 * Our story and what we do for community dogs: founded on kindness and compassion, with the numbers
 * from the "Feed a community dog today" poster and a link to sponsor meals (/sponsor, WhatsApp there as a fallback).
 */
export default function CommunityStory({ className = '' }: { className?: string }) {
  return (
    <section aria-labelledby="our-story" className={`rounded-3xl bg-white border border-orange-100 shadow-sm overflow-hidden p-5 md:p-7 ${className}`}>
      <div className="flex items-center gap-4 md:gap-6">
        <div className="flex-1 min-w-0">
          <p className="font-label text-[11px] md:text-xs font-semibold tracking-[0.2em] uppercase text-orange-700 mb-1">Our story</p>
          <h2 id="our-story" className="font-display text-2xl md:text-3xl font-extrabold text-cocoa leading-tight">
            Founded on kindness
          </h2>
          <p className="text-sm md:text-base text-gray-600 mt-1.5 leading-relaxed max-w-2xl">
            We cook fresh meals for North Bengaluru's furbabies and streeties. Every order helps feed them.
          </p>
        </div>
        <figure className="shrink-0 w-28 sm:w-36 md:w-44">
          <img src={STREETIE_MEAL_PHOTO} alt={STREETIE_MEAL_ALT} loading="lazy" className="w-full aspect-square rounded-2xl object-cover" />
          <figcaption className="text-[10px] md:text-xs font-bold text-orange-700 text-center mt-1">A streetie meal</figcaption>
        </figure>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 md:gap-3 mt-4">
        {STATS.map((s) => (
          <div key={s.value} className="rounded-2xl bg-orange-50 px-3.5 py-3">
            <p className="font-display text-xl md:text-2xl font-extrabold text-cocoa leading-none">{s.value}</p>
            <p className="text-[11px] md:text-sm text-cocoa/75 mt-1 leading-snug">{s.text}</p>
          </div>
        ))}
        <div className="rounded-2xl bg-cocoa px-3.5 py-3">
          <p className="font-display text-xl md:text-2xl font-extrabold text-orange-400 leading-none">₹{COMMUNITY_MEAL_RUPEES}</p>
          <p className="text-[11px] md:text-sm text-white/85 mt-1 leading-snug">feeds one streetie</p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 mt-4">
        <Link
          to="/sponsor"
          className="flex items-center justify-center gap-1.5 bg-orange-500 hover:bg-orange-400 text-cocoa font-bold rounded-2xl px-3 py-3 text-xs sm:text-sm transition-colors"
        >
          <GiPawHeart size={17} className="shrink-0" /> Sponsor meals
        </Link>
        <Link
          to="/cart"
          className="flex items-center justify-center gap-1.5 border-2 border-orange-200 text-orange-700 font-bold rounded-2xl px-3 py-3 text-xs sm:text-sm hover:bg-orange-50 transition-colors"
        >
          Add ₹{COMMUNITY_MEAL_RUPEES} at checkout
        </Link>
      </div>
    </section>
  )
}
