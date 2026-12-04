import { Link } from 'react-router-dom'
import { legalName, taxNote, useBusiness } from '../lib/business'
import { POLICY_LINKS } from '../lib/policies'

/** Footer on every main page: policy links (payment gateways check for these) and business details. */
export default function SiteFooter() {
  const b = useBusiness()
  return (
    <footer className="mt-10 border-t border-gray-200/80 bg-white/60">
      <div className="max-w-6xl mx-auto px-4 md:px-6 py-6 text-xs text-gray-500">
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
