import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { FiArrowLeft } from 'react-icons/fi'
import { POLICIES_UPDATED } from '../../lib/policies'

/** Shared frame for the About, Contact, Pricing and policy pages. */
export default function PolicyLayout({ title, intro, children, updated = true }: { title: string; intro?: string; children: ReactNode; updated?: boolean }) {
  const navigate = useNavigate()
  return (
    <div className="max-w-lg md:max-w-3xl mx-auto px-4 md:px-6 pb-6">
      <div className="pt-6 pb-4 flex items-center gap-3">
        <button
          onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/'))}
          className="p-2 rounded-full hover:bg-gray-100 transition-colors"
          aria-label="Back"
        >
          <FiArrowLeft size={20} className="text-gray-700" />
        </button>
        <div>
          <h1 className="text-xl md:text-2xl font-bold font-display text-gray-900 leading-tight">{title}</h1>
          {intro && <p className="text-xs md:text-sm text-gray-500">{intro}</p>}
        </div>
      </div>
      <article className="bg-white rounded-2xl shadow-sm p-5 md:p-7 text-sm text-gray-700 leading-relaxed space-y-5">
        {children}
        {updated && <p className="text-xs text-gray-400 pt-2 border-t border-gray-100">Last updated: {POLICIES_UPDATED}</p>}
      </article>
    </div>
  )
}

/** A titled block of policy text. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="font-bold text-gray-900 text-base mb-1.5">{title}</h2>
      <div className="space-y-2">{children}</div>
    </section>
  )
}

/** Bullet list with comfortable spacing. */
export function List({ items }: { items: ReactNode[] }) {
  return (
    <ul className="list-disc pl-5 space-y-1">
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  )
}

/** A business detail the owner still has to fill in (admin: Invoice settings). */
export function Missing({ what }: { what: string }) {
  return <span className="inline-block bg-amber-50 border border-amber-200 text-amber-700 text-xs font-semibold px-2 py-0.5 rounded">[{what}: to be added]</span>
}

/** A detail, or the placeholder when it is empty. */
export function Fact({ value, what }: { value: string; what: string }) {
  return value ? <>{value}</> : <Missing what={what} />
}
