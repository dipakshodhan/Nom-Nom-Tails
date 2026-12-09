import Puppy from './Puppy'

/**
 * A wagging pup with a "Thank you" thought bubble: the little dots float up from its head one by
 * one, then the bubble pops in and gently bobs (see .thanks-* in index.css). Sits under the
 * community count on the Kindness page.
 */
export default function ThankYouPup({ className = '' }: { className?: string }) {
  return (
    <section className={`relative flex items-end gap-1 ${className}`} aria-label="A thank you from the streeties">
      <Puppy size={96} excited className="shrink-0 w-[84px] md:w-[96px] h-auto" />
      <div className="relative flex-1 pb-9 md:pb-10">
        {/* Thought dots, smallest nearest the pup */}
        <span className="thanks-dot absolute left-0 bottom-5 w-2.5 h-2.5 rounded-full bg-white ring-1 ring-orange-100 shadow-sm" style={{ animationDelay: '0.2s' }} aria-hidden />
        <span className="thanks-dot absolute left-4 bottom-8 w-4 h-4 rounded-full bg-white ring-1 ring-orange-100 shadow-sm" style={{ animationDelay: '0.5s' }} aria-hidden />
        <div className="thanks-bubble relative ml-8 rounded-[2rem] bg-white ring-1 ring-orange-100 shadow-md shadow-orange-100 px-5 py-3.5">
          <p className="font-display text-2xl font-extrabold text-cocoa leading-none">
            Thank you! <span className="thanks-heart inline-block text-orange-500">♥</span>
          </p>
          <p className="text-xs text-cocoa/70 mt-1">From every streetie you help feed.</p>
        </div>
      </div>
    </section>
  )
}
