/** The Nom Nom Tails wordmark from the live site (public/nomnomlogo_*.png). */
export default function BrandLogo({ className = 'w-12 h-12' }: { className?: string }) {
  const base = import.meta.env.BASE_URL
  return (
    <img
      src={`${base}nomnomlogo_192.png`}
      srcSet={`${base}nomnomlogo_192.png 192w, ${base}nomnomlogo_512.png 512w`}
      sizes="96px"
      width={192}
      height={192}
      alt="Nom Nom Tails"
      className={`object-contain select-none ${className}`}
      draggable={false}
    />
  )
}
