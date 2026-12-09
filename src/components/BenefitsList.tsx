import type { IconType } from 'react-icons'
import { FiZap } from 'react-icons/fi'
import Puppy from './Puppy'
import { GiBiceps, GiHeartPlus, GiJoint, GiPawPrint, GiPill, GiStomach } from 'react-icons/gi'

/** Icon for a benefit, picked from words in its title; the paw is the fallback. */
const ICONS: [RegExp, IconType][] = [
  [/muscle|protein|strength/i, GiBiceps],
  [/bone|joint|calcium/i, GiJoint],
  [/vitamin|mineral|iron/i, GiPill],
  [/tumm|stomach|gut|digest|stool|fib/i, GiStomach],
  [/energy|active/i, FiZap],
  [/heart|coat|skin|immun/i, GiHeartPlus],
]
const capitalise = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)
const iconFor = (title: string) => ICONS.find(([re]) => re.test(title))?.[1] ?? GiPawPrint

/**
 * "Why it's good for dogs". The owner writes one benefit per line as "Benefit: what gives it"
 * (e.g. "Lean muscle: boneless chicken (24%)"); each becomes a row with an icon. Text without that
 * shape shows as a plain paragraph.
 */
export default function BenefitsList({ text }: { text: string }) {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  const rows = lines.map((l) => {
    const at = l.indexOf(':')
    return at > 0 && at < 60 ? { title: l.slice(0, at).trim(), detail: capitalise(l.slice(at + 1).trim()) } : null
  })
  const structured = rows.length > 0 && rows.every(Boolean)

  return (
    <section className="relative bg-orange-50 border border-orange-100 rounded-2xl p-4 mb-5 mt-8">
      <Puppy peek size={58} className="pup-peek-in absolute right-4 -top-[38px] pointer-events-none" />
      <h2 className="brand-label text-[11px] text-orange-800 mb-3 flex items-center gap-1.5">
        <GiPawPrint aria-hidden /> Why it's good for your furbaby
      </h2>
      {structured ? (
        <ul className="flex flex-col gap-3">
          {rows.map((r) => {
            const Icon = iconFor(r!.title)
            return (
              <li key={r!.title} className="flex items-start gap-3">
                <span className="w-9 h-9 shrink-0 rounded-full bg-white border border-orange-100 text-orange-600 flex items-center justify-center" aria-hidden>
                  <Icon size={18} />
                </span>
                <span className="min-w-0 pt-0.5">
                  <span className="block text-sm font-bold text-gray-900 leading-snug">{r!.title}</span>
                  {r!.detail && <span className="block text-[13px] text-gray-600 leading-snug">{r!.detail}</span>}
                </span>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="text-sm text-gray-700 leading-relaxed whitespace-pre-line">{text}</p>
      )}
    </section>
  )
}
