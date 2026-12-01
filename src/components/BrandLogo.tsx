/**
 * Nom Nom Tails Care Collective logo, from the brand kit (public/brand/*.svg).
 * Horizontal for wide, short spaces (min 40px tall); stacked for roomy ones (min 120px tall).
 */
type Variant = 'horizontal' | 'stacked' | 'icon'

const FILES: Record<Variant, { file: string; w: number; h: number }> = {
  horizontal: { file: 'logo-horizontal-orange.svg', w: 3066, h: 510 },
  stacked: { file: 'logo-stacked-orange.svg', w: 1615, h: 1777 },
  icon: { file: 'icon-paw-orange.svg', w: 512, h: 512 },
}

export default function BrandLogo({ variant = 'horizontal', className = 'h-10 w-auto' }: { variant?: Variant; className?: string }) {
  const { file, w, h } = FILES[variant]
  return (
    <img
      src={`${import.meta.env.BASE_URL}brand/${file}`}
      width={w}
      height={h}
      alt={variant === 'icon' ? '' : 'Nom Nom Tails Care Collective'}
      className={`select-none ${className}`}
      draggable={false}
    />
  )
}
