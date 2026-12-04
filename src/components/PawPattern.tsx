import { useId } from 'react'

/** Faint tilted paw-print wallpaper for the dark and orange hero cards. Fills its positioned parent. */
export default function PawPattern({ color = '#fff', opacity = 0.07 }: { color?: string; opacity?: number }) {
  const id = `paws-${useId().replace(/:/g, '')}`
  return (
    <svg className="absolute inset-0 w-full h-full pointer-events-none" style={{ opacity }} aria-hidden>
      <defs>
        <pattern id={id} width="64" height="64" patternUnits="userSpaceOnUse" patternTransform="rotate(-18)">
          <g fill={color}>
            <ellipse cx="16" cy="22" rx="6" ry="5" />
            <circle cx="9" cy="13" r="2.6" />
            <circle cx="14" cy="9" r="2.6" />
            <circle cx="20" cy="9" r="2.6" />
            <circle cx="24" cy="13" r="2.6" />
          </g>
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  )
}
