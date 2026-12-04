import type { ReactNode } from 'react'
import { POLICIES_UPDATED } from '../../lib/policies'
import PageHero from '../../components/PageHero'

/** Shared frame for the About, Contact, Pricing and policy pages. */
export default function PolicyLayout({ title, intro, children, updated = true }: { title: string; intro?: string; children: ReactNode; updated?: boolean }) {
  return (
    <div className="max-w-lg md:max-w-3xl mx-auto px-4 md:px-6 pb-6">
      <PageHero wide back className="mb-4 md:pt-6" eyebrow="Nom Nom Tails" title={title} sub={intro} />
      <article className="bg-white rounded-3xl ring-1 ring-orange-100 shadow-sm p-5 md:p-7 text-sm text-gray-700 leading-relaxed space-y-5">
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
      <h2 className="font-display font-extrabold text-cocoa text-lg mb-1.5">{title}</h2>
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
