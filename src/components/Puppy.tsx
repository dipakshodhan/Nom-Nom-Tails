/**
 * Nom Nom Tails' puppy mascot, drawn in code in the brand colours: a sitting pup that wags its
 * tail, blinks, flops an ear and tilts its head now and then (see .pup-* in index.css). `excited`
 * wags faster; `peek` shows just the head and paws, as if looking over an edge. All motion stops
 * for people who prefer reduced motion.
 */
export default function Puppy({
  size = 96,
  excited = false,
  peek = false,
  className = '',
  title,
}: {
  size?: number
  excited?: boolean
  peek?: boolean
  className?: string
  title?: string
}) {
  return (
    <svg
      viewBox={peek ? '0 14 120 80' : '0 0 120 124'}
      width={size}
      height={peek ? (size * 80) / 120 : (size * 124) / 120}
      className={`pup ${excited ? 'pup-excited' : ''} ${className}`}
      // The wagging tail swings a little past the drawing's edge; let it show instead of clipping it.
      overflow="visible"
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      {!peek && (
        <>
          {/* Tail, behind the body */}
          <path className="pup-tail" d="M82 96 C 98 94, 106 82, 103 66" fill="none" stroke="#f69a50" strokeWidth="9" strokeLinecap="round" />
          {/* Body and chest */}
          <ellipse cx="60" cy="98" rx="27" ry="21" fill="#f69a50" />
          <ellipse cx="60" cy="101" rx="13" ry="14" fill="#fff6ee" />
          {/* Front paws */}
          <ellipse cx="48" cy="117" rx="9" ry="5.5" fill="#f69a50" />
          <ellipse cx="72" cy="117" rx="9" ry="5.5" fill="#f69a50" />
          <path d="M45 117.5h1.5M50 117.5h1.5M69 117.5h1.5M74 117.5h1.5" stroke="#b3560f" strokeWidth="1.4" strokeLinecap="round" />
          {/* Collar and tag */}
          <path d="M40 79 Q60 88 80 79" fill="none" stroke="#3b2a22" strokeWidth="5" strokeLinecap="round" />
          <circle cx="60" cy="87" r="4.2" fill="#fddcc2" stroke="#3b2a22" strokeWidth="1.5" />
        </>
      )}
      {peek && (
        <>
          {/* Tail sticking up behind the head, so the peeking pup wags too */}
          <path className="pup-tail pup-tail-peek" d="M93 95 C 102 90, 110 80, 108 64" fill="none" stroke="#f69a50" strokeWidth="8" strokeLinecap="round" />
          <ellipse cx="42" cy="90" rx="10" ry="6" fill="#f69a50" />
          <ellipse cx="78" cy="90" rx="10" ry="6" fill="#f69a50" />
        </>
      )}
      <g className="pup-head">
        {/* Ears */}
        <ellipse className="pup-ear-l" cx="34" cy="50" rx="10.5" ry="19" fill="#b3560f" transform="rotate(18 34 36)" />
        <ellipse className="pup-ear-r" cx="86" cy="50" rx="10.5" ry="19" fill="#b3560f" transform="rotate(-18 86 36)" />
        {/* Head */}
        <circle cx="60" cy="52" r="28" fill="#f69a50" />
        <ellipse cx="72" cy="44" rx="10" ry="9" fill="#f48229" />
        {/* Cheeks */}
        <circle cx="41" cy="61" r="4.5" fill="#f27a5c" opacity="0.35" />
        <circle cx="79" cy="61" r="4.5" fill="#f27a5c" opacity="0.35" />
        {/* Muzzle */}
        <ellipse cx="60" cy="63" rx="15" ry="11" fill="#fff6ee" />
        {/* Eyes */}
        <g className="pup-eyes">
          <circle cx="49" cy="47" r="3.8" fill="#3b2a22" />
          <circle cx="71" cy="47" r="3.8" fill="#3b2a22" />
          <circle cx="50.3" cy="45.7" r="1.2" fill="#fff" />
          <circle cx="72.3" cy="45.7" r="1.2" fill="#fff" />
        </g>
        {/* Nose, mouth, tongue */}
        <ellipse cx="60" cy="57" rx="5" ry="3.6" fill="#3b2a22" />
        <path d="M60 60.5 V63 M53.5 63 Q57 67 60 63 Q63 67 66.5 63" fill="none" stroke="#3b2a22" strokeWidth="1.6" strokeLinecap="round" />
        <path className="pup-tongue" d="M57 65.5 Q60 75 63 65.5 Z" fill="#f2788a" />
      </g>
    </svg>
  )
}
