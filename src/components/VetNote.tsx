import { GiStethoscope } from 'react-icons/gi'

/** Shared nutrition disclaimer for every home pet food dish (same wording as the EasyBase master sheets). */
export const VET_NOTE =
  "Every furbaby is different. Please ask your veterinarian or a pet nutritionist about your furbaby's specific nutrition needs, and use suitable supplements where needed to meet them for a long, healthy life. Our home-made meals do not replace veterinary advice."

/** Second line Dipak added: why we do this. */
export const VET_NOTE_PROMISE =
  "We're here to make life easier for pet parents and love working with you. Every order also helps feed our community dogs."

export default function VetNote({ className = 'mb-5' }: { className?: string }) {
  return (
    <section className={`flex items-start gap-3 bg-orange-50/60 ring-1 ring-orange-100 rounded-2xl px-3.5 py-3 ${className}`} aria-label="Nutrition note">
      <span className="w-8 h-8 shrink-0 rounded-xl bg-white text-orange-700 ring-1 ring-orange-100 flex items-center justify-center" aria-hidden>
        <GiStethoscope size={17} />
      </span>
      <div>
        <h2 className="text-[13px] font-extrabold text-cocoa leading-tight mb-0.5">Ask your vet</h2>
        <p className="text-xs text-gray-600 leading-relaxed">{VET_NOTE}</p>
        <p className="text-xs text-cocoa font-semibold leading-relaxed mt-1.5">{VET_NOTE_PROMISE}</p>
      </div>
    </section>
  )
}
