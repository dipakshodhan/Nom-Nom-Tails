import { Link } from 'react-router-dom'
import { FaWhatsapp } from 'react-icons/fa'

/** Price of one community dog meal shown in the story. Checkout reads the live price from the API. */
export const COMMUNITY_MEAL_RUPEES = 15

const SPONSOR_URL = `https://wa.me/919916869595?text=${encodeURIComponent("Hi! I'd like to sponsor meals for community dogs.")}`

const STATS = [
  { value: '12,000+ kg', text: 'of food produced every month' },
  { value: '100+', text: 'feeders supported' },
  { value: '1,000+', text: 'meals served to community dogs every day' },
]

/**
 * Our story and what we do for community dogs: founded on kindness and compassion, with the numbers
 * from the "Feed a community dog today" poster and the WhatsApp number to sponsor meals.
 */
export default function CommunityStory({ className = '' }: { className?: string }) {
  return (
    <section aria-labelledby="our-story" className={`rounded-3xl bg-white border border-orange-100 shadow-sm overflow-hidden ${className}`}>
      <div className="px-5 pt-5 md:px-7 md:pt-7">
        <p className="font-label text-[11px] md:text-xs font-semibold tracking-[0.2em] uppercase text-orange-700 mb-1">Our story</p>
        <h2 id="our-story" className="font-display text-2xl md:text-3xl font-extrabold text-cocoa leading-tight">
          Founded on Kindness and Compassion
        </h2>
        <p className="text-sm md:text-base text-gray-600 mt-2 leading-relaxed max-w-2xl">
          Nom Nom Tails Care Collective was founded on kindness and compassion. We cook fresh, home-cooked meals for North
          Bengaluru's dogs: the pets in your home and the community dogs who live on our streets. Every order you place helps
          us feed them.
        </p>
      </div>

      <div className="px-5 md:px-7 pt-5">
        <h3 className="font-display text-lg md:text-xl font-extrabold text-cocoa">Feed a community dog today</h3>
        <p className="text-xs md:text-sm text-gray-500">Fresh, home-cooked meals for North Bengaluru's dogs</p>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 px-5 md:px-7 pt-3">
        {STATS.map((s) => (
          <div key={s.value} className="rounded-2xl bg-orange-50 p-4">
            <p className="font-display text-2xl md:text-3xl font-extrabold text-cocoa leading-none">{s.value}</p>
            <p className="text-xs md:text-sm text-cocoa/80 mt-1.5 leading-snug">{s.text}</p>
          </div>
        ))}
        <div className="rounded-2xl bg-cocoa p-4">
          <p className="font-display text-2xl md:text-3xl font-extrabold text-orange-400 leading-none">₹{COMMUNITY_MEAL_RUPEES}</p>
          <p className="text-xs md:text-sm text-white/90 mt-1.5 leading-snug">per meal: all it takes to feed one dog</p>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-2 px-5 md:px-7 py-5">
        <a
          href={SPONSOR_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="flex-1 flex items-center justify-center gap-2 bg-orange-500 hover:bg-orange-400 text-cocoa font-bold rounded-2xl px-4 py-3 text-sm transition-colors"
        >
          <FaWhatsapp size={18} /> Sponsor meals: WhatsApp 99168 69595
        </a>
        <Link
          to="/cart"
          className="flex-1 flex items-center justify-center gap-2 border-2 border-orange-200 text-orange-700 font-bold rounded-2xl px-4 py-3 text-sm hover:bg-orange-50 transition-colors"
        >
          🐕 Add ₹{COMMUNITY_MEAL_RUPEES} meals at checkout
        </Link>
      </div>
    </section>
  )
}
