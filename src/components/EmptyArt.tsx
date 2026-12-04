import type { ReactNode } from 'react'
import Puppy from './Puppy'

/**
 * The picture on an empty screen: by default our wagging puppy in a peach bubble, or a brand-orange
 * bubble with an icon. Soft rings ripple out behind either.
 */
export default function EmptyArt({ icon, className = '' }: { icon?: ReactNode; className?: string }) {
  if (!icon) {
    return (
      <div className={`relative w-32 h-32 mx-auto mb-4 ${className}`} aria-hidden>
        <span className="absolute inset-2 rounded-full bg-orange-100 animate-ripple" />
        <span className="absolute inset-2 rounded-full bg-orange-100 animate-ripple [animation-delay:1.2s]" />
        <span className="absolute inset-2 rounded-full bg-peach" />
        <Puppy size={104} className="absolute left-1/2 bottom-0 -translate-x-1/2" />
      </div>
    )
  }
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
