import { FiArrowUpRight } from 'react-icons/fi'

const base = import.meta.env.BASE_URL

const products = [
  { photo: 'bow-tie', label: 'Bow ties', alt: 'Dog wearing a yellow dinosaur-print Pupkies bow tie' },
  { photo: 'hearts-bandana', label: 'Bandanas', alt: 'Black Labrador wearing a red hearts Pupkies bandana' },
  { photo: 'harness', label: 'Harnesses', alt: 'Golden retriever wearing a green and pink Pupkies harness' },
]

/** Home banner for our friends at Pupkies (handmade pet accessories), who link to us from their site too. */
export default function PartnerBanner({ className = '' }: { className?: string }) {
  return (
    <a
      href="https://www.pupkies.shop/"
      target="_blank"
      rel="noopener"
      className={`lift block md:flex md:items-center md:gap-8 rounded-3xl bg-white text-cocoa p-4 md:p-6 ring-1 ring-orange-100 shadow-sm ${className}`}
    >
      <div className="md:flex-1 min-w-0">
        <p className="text-xs md:text-sm font-semibold text-gray-600">Our friends at</p>
        <img
          src={`${base}partners/pupkies-logo.webp`}
          alt="Pupkies, curated for a cause"
          width={600}
          height={241}
          loading="lazy"
          className="w-36 md:w-48 h-auto mt-1"
        />
        <p className="mt-2 text-base md:text-lg font-bold leading-snug">Handmade accessories for your furbaby</p>
        <p className="mt-0.5 text-xs md:text-sm text-gray-600">They support animal welfare too</p>
        <Shop className="hidden md:inline-flex mt-4" />
      </div>
      <ul className="grid grid-cols-3 gap-2 md:gap-4 mt-3 md:mt-0 md:w-[62%]">
        {products.map((p) => (
          <li key={p.photo}>
            <img
              src={`${base}partners/pupkies-${p.photo}.webp`}
              alt={p.alt}
              width={480}
              height={600}
              loading="lazy"
              className="w-full aspect-[4/5] rounded-2xl object-cover"
            />
            <p className="mt-1.5 text-center text-xs md:text-sm font-bold">{p.label}</p>
          </li>
        ))}
      </ul>
      <Shop className="flex md:hidden mt-3" />
    </a>
  )
}

function Shop({ className }: { className: string }) {
  return (
    <span className={`items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-cocoa px-4 py-2.5 text-sm font-bold text-white ${className}`}>
      Shop Pupkies <FiArrowUpRight size={14} aria-hidden />
    </span>
  )
}
