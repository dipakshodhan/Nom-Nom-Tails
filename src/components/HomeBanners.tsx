import type React from 'react'
import { FiArrowRight } from 'react-icons/fi'
import { GiPawPrint } from 'react-icons/gi'

/**
 * Home banners in the brand kit style: an orange or cream ground, kibble dots, one big disc
 * with a logo icon and small brown/peach satellite circles, a Baloo 2 headline in brown and
 * a brown CTA pill. Built in code so they stay sharp and readable at every size.
 */

const base = import.meta.env.BASE_URL

function Disc({ icon, ground }: { icon: 'bowl' | 'paw'; ground: 'white' | 'orange' }) {
  return (
    <div className="relative shrink-0 w-28 h-28 sm:w-24 sm:h-24 lg:w-40 lg:h-40 xl:w-44 xl:h-44" aria-hidden>
      <span className="absolute -left-2 top-1 w-5 h-5 lg:w-7 lg:h-7 rounded-full bg-cocoa" />
      <span className="absolute -right-1 bottom-0 w-8 h-8 lg:w-11 lg:h-11 rounded-full bg-peach" />
      <div
        className={`relative w-full h-full rounded-full flex items-center justify-center shadow-[0_12px_30px_-12px_rgb(59_42_34/0.35)] transition-transform duration-500 ease-[var(--ease-spring)] group-hover:scale-105 group-hover:-rotate-6 ${
          ground === 'white' ? 'bg-white' : 'bg-orange-500'
        }`}
      >
        {icon === 'bowl' ? (
          <img src={`${base}brand/icon-bowl-orange.svg`} alt="" className="w-[78%] h-[78%]" />
        ) : (
          <img src={`${base}brand/icon-paw-orange.svg`} alt="" className="w-full h-full" />
        )}
      </div>
    </div>
  )
}

function Pill({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap bg-cocoa text-white text-xs sm:text-sm font-bold pl-4 pr-3 py-2 rounded-full shadow-md shadow-cocoa/20 transition-[gap] group-hover:gap-2.5">
      {children}
      <FiArrowRight size={14} />
    </span>
  )
}

const card =
  'stagger lift group relative overflow-hidden rounded-2xl md:rounded-3xl text-left text-cocoa flex items-center gap-3 sm:gap-4 p-4 sm:p-5 lg:p-7 min-h-[168px] lg:min-h-[220px] shadow-sm'

export function OrderBanner({ href, index = 0 }: { href: string; index?: number }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={`${card} bg-orange-500 kibble`} style={{ '--i': index } as React.CSSProperties}>
      <div className="relative flex-1 min-w-0">
        <p className="brand-label text-[10px] sm:text-[11px] text-cocoa/80 mb-1">Community dog food</p>
        <h2 className="text-2xl sm:text-[1.6rem] lg:text-4xl leading-none mb-1.5">Order a full bowl</h2>
        <p className="text-xs sm:text-sm text-cocoa/85 font-semibold mb-3 max-w-[22ch]">Cooked fresh every morning in our Sahakar Nagar kitchen.</p>
        <Pill>Order on WhatsApp</Pill>
      </div>
      <Disc icon="bowl" ground="white" />
    </a>
  )
}

export function MealPlanBanner({ onClick, index = 1 }: { onClick: () => void; index?: number }) {
  return (
    <button
      onClick={onClick}
      className={`${card} w-full border-0 cursor-pointer bg-white kibble-orange ring-1 ring-orange-100`}
      style={{ '--i': index } as React.CSSProperties}
    >
      <div className="relative flex-1 min-w-0">
        <p className="brand-label text-[10px] sm:text-[11px] text-orange-700 mb-1">Subscribe &amp; save</p>
        <h2 className="text-2xl sm:text-[1.7rem] lg:text-4xl leading-none mb-2">Daily meals</h2>
        <ul className="text-xs sm:text-sm font-semibold text-cocoa/85 mb-3 space-y-0.5">
          {['Sized to your furbaby\'s weight', 'Try 1 day, then weekly or monthly', 'Pause or skip any day'].map((t) => (
            <li key={t} className="flex items-center gap-1.5">
              <GiPawPrint className="text-orange-500 shrink-0" size={12} aria-hidden />
              {t}
            </li>
          ))}
        </ul>
        <Pill>Plan for my furbaby</Pill>
      </div>
      <Disc icon="paw" ground="white" />
    </button>
  )
}
