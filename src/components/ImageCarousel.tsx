import { useEffect, useRef, useState } from 'react'
import { FiChevronLeft, FiChevronRight } from 'react-icons/fi'
import type { ProductImage } from '../types'

const FALLBACK_IMG = 'https://placehold.co/600x600/f97316/white?text=🐾'

/**
 * A dish's photos: swipe on a phone (native scroll snapping, so it feels like any photo app), arrows
 * on a computer, dots to show where you are. One photo shows as a plain image.
 */
export default function ImageCarousel({ images, name, className = '' }: { images: ProductImage[]; name: string; className?: string }) {
  const track = useRef<HTMLDivElement>(null)
  const [index, setIndex] = useState(0)
  const list = images.length ? images : [{ url: FALLBACK_IMG, alt: '' }]
  const many = list.length > 1

  useEffect(() => {
    const el = track.current
    if (!el || !many) return
    const onScroll = () => setIndex(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)))
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [many])

  const go = (i: number) => {
    const el = track.current
    if (!el) return
    const next = Math.max(0, Math.min(list.length - 1, i))
    el.scrollTo({ left: next * el.clientWidth, behavior: 'smooth' })
  }

  return (
    <div
      role={many ? 'region' : undefined}
      aria-roledescription={many ? 'carousel' : undefined}
      aria-label={many ? `${name} photos` : undefined}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') go(index + 1)
        if (e.key === 'ArrowLeft') go(index - 1)
      }}
    >
      <div className={`relative ${className}`}>
        <div ref={track} className="flex h-full overflow-x-auto snap-x snap-mandatory scroll-smooth scrollbar-hide" tabIndex={many ? 0 : undefined}>
          {list.map((img, i) => (
            <img
              key={`${img.url}-${i}`}
              src={img.url}
              alt={img.alt || (many ? `${name}, photo ${i + 1} of ${list.length}` : name)}
              loading={i === 0 ? 'eager' : 'lazy'}
              draggable={false}
              className="w-full h-full flex-none object-cover snap-center select-none"
              onError={(e) => {
                ;(e.target as HTMLImageElement).src = FALLBACK_IMG
              }}
            />
          ))}
        </div>
        {many && (
          <>
            <button
              type="button"
              onClick={() => go(index - 1)}
              disabled={index === 0}
              className="hidden md:flex absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 bg-white/90 rounded-full items-center justify-center shadow-md disabled:opacity-0 transition-opacity"
              aria-label="Previous photo"
            >
              <FiChevronLeft size={20} className="text-gray-800" />
            </button>
            <button
              type="button"
              onClick={() => go(index + 1)}
              disabled={index === list.length - 1}
              className="hidden md:flex absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 bg-white/90 rounded-full items-center justify-center shadow-md disabled:opacity-0 transition-opacity"
              aria-label="Next photo"
            >
              <FiChevronRight size={20} className="text-gray-800" />
            </button>
            <span className="absolute top-[22px] right-16 text-[11px] font-medium text-white/90 bg-black/25 rounded-full px-2 py-0.5" aria-hidden>
              {index + 1}/{list.length}
            </span>
          </>
        )}
      </div>
      {/* Dots sit under the photo, not on it, so they never cover text on designed images. */}
      {many && (
        <div className="flex items-center justify-center gap-1.5 bg-white pt-3 pb-1">
          {list.map((_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => go(i)}
              aria-label={`Show photo ${i + 1}`}
              aria-current={i === index}
              className={`h-2 rounded-full transition-all ${i === index ? 'w-5 bg-orange-500' : 'w-2 bg-gray-300'}`}
            />
          ))}
        </div>
      )}
    </div>
  )
}
