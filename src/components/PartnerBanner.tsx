import { FiArrowUpRight } from 'react-icons/fi'

const base = import.meta.env.BASE_URL

/** Home banner for our friends at Pupkies (handmade pet accessories), who link to us from their site too. */
export default function PartnerBanner({ className = '' }: { className?: string }) {
  return (
    <a
      href="https://www.pupkies.shop/"
      target="_blank"
      rel="noopener"
      className={`lift group flex items-stretch overflow-hidden rounded-3xl bg-white text-cocoa ring-1 ring-orange-100 shadow-sm ${className}`}
    >
      <img
        src={`${base}partners/pupkies-bandana.webp`}
        alt="Golden retriever wearing a floral Pupkies bandana"
        width={640}
        height={640}
        loading="lazy"
        className="w-[42%] md:w-72 shrink-0 object-cover object-left"
      />
      <div className="flex-1 min-w-0 flex flex-col items-start justify-center p-4 md:px-8 md:py-7">
        <p className="text-xs md:text-sm font-semibold text-gray-600">Our friends at</p>
        <img
          src={`${base}partners/pupkies-logo.webp`}
          alt="Pupkies, curated for a cause"
          width={600}
          height={241}
          loading="lazy"
          className="w-32 md:w-48 h-auto mt-1"
        />
        <p className="mt-2 text-sm md:text-lg font-bold leading-snug">Handmade bow ties, bandanas and harnesses for your furbaby</p>
        <p className="mt-1 text-xs md:text-sm text-gray-600">They support animal welfare too</p>
        <span className="mt-3 inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-cocoa px-4 py-2 text-xs md:text-sm font-bold text-white">
          Shop Pupkies <FiArrowUpRight size={14} aria-hidden />
        </span>
      </div>
    </a>
  )
}
