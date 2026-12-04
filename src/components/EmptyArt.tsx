import type { ReactNode } from 'react'

/**
 * The picture on an empty screen: a brand-orange bubble with an icon that gently floats while soft
 * rings ripple out behind it. Replaces emoji, which look different (and off-brand) on every phone.
 */
export default function EmptyArt({ icon, className = '' }: { icon: ReactNode; className?: string }) {
  return (
    <div className={`relative w-24 h-24 mx-auto mb-5 ${className}`} aria-hidden>
      <span className="absolute inset-0 rounded-full bg-orange-200 animate-ripple" />
      <span className="absolute inset-0 rounded-full bg-orange-200 animate-ripple [animation-delay:1.2s]" />
      <span className="relative w-full h-full rounded-full bg-gradient-to-br from-orange-400 to-orange-500 text-white flex items-center justify-center shadow-lg shadow-orange-300/50 animate-float">
        {icon}
      </span>
    </div>
  )
}
