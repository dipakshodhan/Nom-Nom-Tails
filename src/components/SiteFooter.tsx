import { Link } from 'react-router-dom'
import { legalName, taxNote, useBusiness } from '../lib/business'
import { POLICY_LINKS } from '../lib/policies'
import InstagramFollow from './InstagramFollow'
import Puppy from './Puppy'

/** Footer on every page: Instagram follow, policy links (payment gateways check for these) and business details. */
export default function SiteFooter({ className = 'mt-16', pup = true }: { className?: string; pup?: boolean }) {
  const b = useBusiness()
  return (
    <footer className={`${className} border-t border-gray-200/80 bg-white/60`}>
      <div className="relative max-w-6xl mx-auto px-4 md:px-6 py-6 text-xs text-gray-500">
        {pup && <Puppy size={52} className="absolute right-5 md:right-8 -top-[54px] pointer-events-none" />}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-4">
          <InstagramFollow />
          <span className="text-gray-500">Daily bowls, happy furbabies and fed streeties.</span>
        </div>
        <nav aria-label="Policies" className="flex flex-wrap gap-x-4 gap-y-2 mb-3">
          {POLICY_LINKS.map((l) => (
            <Link key={l.to} to={l.to} className="font-medium text-gray-600 hover:text-orange-700 hover:underline">
              {l.label}
            </Link>
          ))}
        </nav>
        <p>
          © {new Date().getFullYear()} {legalName(b)}
          {b.gstin && <> · GSTIN {b.gstin}</>} · Bengaluru, Karnataka · Prices in ₹, {taxNote(b)}
        </p>
      </div>
    </footer>
  )
}
