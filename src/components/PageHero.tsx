import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { FiArrowLeft } from 'react-icons/fi'
import PawPattern from './PawPattern'
import Puppy from './Puppy'

export type HeroTone = 'cocoa' | 'orange'

/**
 * The page-top hero card used across the app: a dark cocoa (or orange) rounded card with a soft
 * glow, faint paw prints, an eyebrow pill, a big display title and, by default, our puppy peeking
 * up from the bottom edge. Same look as the home and sponsor banners.
 *
 * `back` shows a round back button (true, or the path to use when there is no history).
 * `art` replaces the puppy; pass null for none. `right` sits top-right (a small action button).
 */
export default function PageHero({
  title,
  eyebrow,
  sub,
  art,
  tone = 'cocoa',
  back = false,
  right,
  children,
  className = '',
  wide = false,
}: {
  title: ReactNode
  eyebrow?: ReactNode
  sub?: ReactNode
  art?: ReactNode | null
  tone?: HeroTone
  back?: boolean | string
  right?: ReactNode
  children?: ReactNode
  className?: string
  /** Match the wider page layouts (cart, checkout, policies) instead of the narrow account pages. */
  wide?: boolean
}) {
  const navigate = useNavigate()
  const dark = tone === 'cocoa'
  const goBack = () => {
    if (window.history.state?.idx > 0) navigate(-1)
    else navigate(typeof back === 'string' ? back : '/')
  }
  // On the orange card the orange pup gets a soft cocoa shadow so its head and tail stand out.
  const picture =
    art === undefined ? (
      <Puppy
        peek
        size={96}
        className={`pup-peek-in w-[84px] md:w-[104px] h-auto ${dark ? '' : 'drop-shadow-[0_2px_3px_rgba(59,42,34,0.45)]'}`}
      />
    ) : (
      art
    )

  return (
    <header
      className={`${wide ? '' : 'px-4 max-w-lg mx-auto'} ${className}`}
      style={{ paddingTop: 'calc(env(safe-area-inset-top) + 1rem)' }}
    >
      <div
        className={`stagger relative overflow-hidden rounded-3xl p-4 md:p-6 ${
          dark ? 'bg-cocoa text-white shadow-lg shadow-cocoa/20' : 'bg-orange-500 text-cocoa shadow-lg shadow-orange-500/25'
        }`}
      >
        <span
          className={`absolute -right-16 -top-16 w-56 h-56 rounded-full blur-2xl ${dark ? 'bg-orange-500/30' : 'bg-white/30'}`}
          aria-hidden
        />
        <PawPattern color={dark ? '#fff' : '#3b2a22'} opacity={dark ? 0.07 : 0.08} />

        {(back || right) && (
          <div className="relative flex items-center justify-between gap-2 mb-3">
            {back ? (
              <button
                onClick={goBack}
                className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
                  dark ? 'bg-white/10 hover:bg-white/20 text-white' : 'bg-cocoa/10 hover:bg-cocoa/20 text-cocoa'
                }`}
                aria-label="Back"
              >
                <FiArrowLeft size={18} />
              </button>
            ) : (
              <span />
            )}
            {right}
          </div>
        )}

        <div className={`relative ${picture ? 'pr-[104px] md:pr-[132px]' : ''}`}>
          {eyebrow && (
            <p
              className={`inline-flex items-center gap-1.5 rounded-full text-[10px] sm:text-[11px] font-extrabold tracking-[0.14em] uppercase px-2.5 py-1 mb-1.5 ${
                dark ? 'bg-orange-500 text-cocoa' : 'bg-cocoa text-orange-300'
              }`}
            >
              {eyebrow}
            </p>
          )}
          <h1 className="font-display text-[1.6rem] sm:text-3xl md:text-4xl font-extrabold leading-[1.05]">{title}</h1>
          {sub && <p className={`text-sm mt-1 max-w-[40ch] ${dark ? 'text-white/75' : 'text-cocoa/80'}`}>{sub}</p>}
          {children}
        </div>

        {picture && <div className="absolute right-7 md:right-9 bottom-0 pointer-events-none" aria-hidden>{picture}</div>}
      </div>
    </header>
  )
}

/** Small pill for PageHero's `right` slot, readable on both tones. */
export const heroActionClass =
  'inline-flex items-center gap-1.5 rounded-full bg-orange-500 text-cocoa font-extrabold text-sm px-3.5 py-2 shadow-md shadow-orange-500/30 active:scale-95 transition-transform disabled:opacity-60'
