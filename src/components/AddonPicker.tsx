import { FiCheck } from 'react-icons/fi'
import { optionFor } from '../lib/addons'
import { rupees } from '../lib/sizing'
import type { AddonGroup } from '../types'

/**
 * Lets the customer pick a dish's add-ons ("Extra chicken", "Extra vegetables"). Single-choice
 * groups work like radio buttons, the others like checkboxes. For a dish priced by the dog's weight,
 * prices are per meal and follow the chosen size.
 */
export default function AddonPicker({
  groups,
  picked,
  onChange,
  sizeId,
  perMeal = false,
}: {
  groups: AddonGroup[]
  picked: string[]
  onChange: (picked: string[]) => void
  sizeId?: string
  perMeal?: boolean
}) {
  const toggle = (g: AddonGroup, id: string) => {
    const on = picked.includes(id)
    if (g.multiple) return onChange(on ? picked.filter((x) => x !== id) : [...picked, id])
    // One per group: picking another replaces it; tapping the picked one clears it unless the group is required.
    const others = picked.filter((x) => !g.options.some((o) => o.id === x))
    onChange(on ? (g.required ? picked : others) : [...others, id])
  }

  return (
    <>
      {groups.map((g) => (
        <section key={g.id} className="mb-5">
          <h2 className="brand-label text-[11px] text-gray-500 mb-2 flex items-center gap-2">
            {g.name}
            <span className="normal-case tracking-normal font-sans font-medium text-gray-400">
              {g.multiple ? 'pick any' : 'pick one'}
            </span>
            {g.required && <span className="normal-case tracking-normal font-sans text-[10px] font-bold bg-orange-100 text-orange-700 px-2 py-0.5 rounded-full">Required</span>}
          </h2>
          <div className="flex flex-col gap-2" role={g.multiple ? 'group' : 'radiogroup'} aria-label={g.name}>
            {g.options.map((o) => {
              const on = picked.includes(o.id)
              const { price, grams } = optionFor(o, sizeId)
              return (
                <button
                  key={o.id}
                  type="button"
                  role={g.multiple ? 'checkbox' : 'radio'}
                  aria-checked={on}
                  onClick={() => toggle(g, o.id)}
                  className={`flex items-center gap-3 text-left rounded-2xl border-2 px-3 py-2.5 transition-colors ${
                    on ? 'border-orange-400 bg-orange-50' : 'border-gray-100 bg-white hover:border-orange-200'
                  }`}
                >
                  <span
                    className={`w-5 h-5 border-2 flex items-center justify-center shrink-0 ${g.multiple ? 'rounded-md' : 'rounded-full'} ${
                      on ? 'border-orange-500 bg-orange-500' : 'border-gray-300'
                    }`}
                  >
                    {on && <FiCheck size={12} className="text-cocoa" />}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-semibold text-gray-900 text-sm">{o.name}</span>
                    {grams ? <span className="block text-xs text-gray-500">+{Math.round(grams)} g{perMeal ? ' a meal' : ''}</span> : null}
                  </span>
                  <span className="text-sm font-bold text-gray-900 shrink-0">
                    {price > 0 ? `+₹${rupees(price)}${perMeal ? '/meal' : ''}` : <span className="text-gray-400 font-medium">Free</span>}
                  </span>
                </button>
              )
            })}
          </div>
        </section>
      ))}
    </>
  )
}
