import type React from 'react'
import { FiArrowRight } from 'react-icons/fi'
import { FaWhatsapp } from 'react-icons/fa'
import { STREETIE_MEAL_ALT, STREETIE_MEAL_PHOTO_TIGHT } from '../lib/streetieMeal'

/**
 * The two home cards, side by side on every screen: feed the streeties (WhatsApp order) and
 * daily meals for your furbaby. Same shape so they read as a pair: a round food photo top-right, a
 * small label, a Baloo 2 headline, one short line and a pill pinned to the bottom.
 */

const base = import.meta.env.BASE_URL

function Disc({ icon, tone }: { icon: 'bowl' | 'meal'; tone: 'dark' | 'light' }) {
  return (
    <div className="absolute -top-3 -right-3 w-20 h-20 sm:w-24 sm:h-24 md:top-1/2 md:-translate-y-1/2 md:right-5 lg:right-7 lg:w-32 lg:h-32" aria-hidden>
      <span
        className={`absolute inset-0 rounded-full ${tone === 'dark' ? 'bg-white/10' : 'bg-orange-100'} scale-125 transition-transform duration-700 ease-[var(--ease-out-soft)] group-hover:scale-150`}
      />
      <div
        className={`relative w-full h-full rounded-full flex items-center justify-center transition-transform duration-500 ease-[var(--ease-spring)] group-hover:-rotate-12 group-hover:scale-105 ${
          tone === 'dark' ? 'bg-orange-500' : 'bg-white shadow-md shadow-black/10'
        }`}
      >
        {icon === 'bowl' ? (
          <img src={STREETIE_MEAL_PHOTO_TIGHT} alt={STREETIE_MEAL_ALT} loading="lazy" className="w-full h-full rounded-full object-cover ring-[3px] ring-orange-500" />
        ) : (
          <img src={`${base}dishes/easybase/easybase-bowl-tight.webp`} alt="A bowl of EasyBase: chicken, organs and veggies with rice" loading="lazy" className="w-full h-full rounded-full object-cover ring-[3px] ring-orange-500" />
        )}
      </div>
    </div>
  )
}

function Pill({ children, tone }: { children: React.ReactNode; tone: 'dark' | 'light' }) {
  return (
    <span
      className={`mt-auto self-start inline-flex items-center gap-1.5 whitespace-nowrap text-xs sm:text-sm font-bold pl-3 pr-2.5 sm:pl-4 sm:pr-3 py-2 rounded-full transition-[gap] group-hover:gap-2.5 ${
        tone === 'dark' ? 'bg-orange-500 text-cocoa shadow-md shadow-black/20' : 'bg-cocoa text-white shadow-md shadow-cocoa/20'
      }`}
    >
      {children}
    </span>
  )
}

const card =
  'stagger lift group relative overflow-hidden rounded-3xl text-left flex flex-col p-4 sm:p-5 md:pr-32 lg:p-7 lg:pr-40 min-h-[200px] sm:min-h-[210px] md:min-h-[190px] lg:min-h-[220px] shadow-sm'

export function OrderBanner({ href, index = 0 }: { href: string; index?: number }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`${card} bg-cocoa text-white`}
      style={{ '--i': index } as React.CSSProperties}
    >
      <Disc icon="bowl" tone="dark" />
      <p className="brand-label text-[11px] sm:text-xs text-orange-300 mt-14 sm:mt-16 md:mt-1 mb-1">For streeties</p>
      <h2 className="text-[clamp(1.15rem,5.4vw,1.35rem)] sm:text-3xl lg:text-4xl leading-none mb-1.5">Feed a streetie</h2>
      <p className="text-xs sm:text-sm text-white/75 font-semibold mb-3 max-w-[24ch]">Fresh bowls for community dogs near you.</p>
      <Pill tone="dark">
        <FaWhatsapp size={15} /> Order
      </Pill>
    </a>
  )
}

export function MealPlanBanner({ onClick, index = 1 }: { onClick: () => void; index?: number }) {
  return (
    <button
      onClick={onClick}
      className={`${card} w-full border-0 cursor-pointer bg-white text-cocoa ring-1 ring-orange-100`}
      style={{ '--i': index } as React.CSSProperties}
    >
      <Disc icon="meal" tone="light" />
      <p className="brand-label text-[11px] sm:text-xs text-orange-700 mt-14 sm:mt-16 md:mt-1 mb-1">Subscribe &amp; save</p>
      <h2 className="text-[clamp(1.15rem,5.4vw,1.35rem)] sm:text-3xl lg:text-4xl leading-none mb-1.5">Daily meals</h2>
      <p className="text-xs sm:text-sm text-cocoa/70 font-semibold mb-3 max-w-[24ch]">Sized for your furbaby. Pause any day.</p>
      <Pill tone="light">
        Plan meals <FiArrowRight size={14} />
      </Pill>
    </button>
  )
}
