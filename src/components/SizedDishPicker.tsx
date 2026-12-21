import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FiCheck, FiInfo } from 'react-icons/fi'
import { useAuth } from '../context/AuthContext'
import { useCart } from '../context/CartContext'
import { useToast } from '../context/ToastContext'
import { SubscriptionsApi } from '../lib/api'
import { WHATSAPP_NUMBER } from '../lib/serviceability'
import { dayPrice, deliveryPerDay, grams, mealOptions, mealsText, minWeight, rupees, sizeForWeight, termPrice } from '../lib/sizing'
import { addonsPrice, addonsText, chosenAddons, defaultPicks, missingGroup } from '../lib/addons'
import AddonPicker from './AddonPicker'
import { GiPawPrint, GiSittingDog } from 'react-icons/gi'
import { pawBurst } from '../lib/pawFx'
import type { ChosenAddon, DishSize, Pet, PlanTerm, Portion, PortionStyle, Product, Sizing } from '../types'

const subscriptionsApi = new SubscriptionsApi()

type Choice = 'TRIAL' | PlanTerm

/** The portion the server will work out for this size and style, so the cart can show it straight away. */
export function buildPortion(sizing: Sizing, size: DishSize, style: PortionStyle, addons: ChosenAddon[] = [], meals = sizing.mealsPerDay): Portion | null {
  const o = size.options[style]
  if (!o) return null
  const styleLabel = sizing.styles.find((s) => s.id === style)?.label ?? style
  const extra = addonsPrice(addons)
  const label = `${size.name} (up to ${size.maxWeightKg} kg) · ${styleLabel} · ${meals} × ${Math.round(o.grams)} g a day`
  return {
    sizeId: size.id,
    style,
    sizeName: size.name,
    maxWeightKg: size.maxWeightKg,
    styleLabel,
    mealGrams: o.grams,
    mealsPerDay: meals,
    mealPrice: o.mealPrice,
    dayPrice: (o.mealPrice + extra) * meals,
    deliveryFeePerDay: sizing.deliveryFeePerDay,
    label: addons.length ? `${label} · ${addonsText(addons)}` : label,
    trial: true,
    ...(addons.length ? { addons, addonsMealPrice: extra } : {}),
  }
}

/**
 * Size, style and plan picker for a dish priced by the dog's weight. The size starts on the one
 * that fits the customer's dog; one trial day goes in the cart, weekly and monthly go to subscribe.
 */
export default function SizedDishPicker({ product, pets }: { product: Product; pets: Pet[] }) {
  const sizing = product.sizing!
  const navigate = useNavigate()
  const { token } = useAuth()
  const { addTrial } = useCart()
  const { showToast } = useToast()
  const sizes = useMemo(() => [...sizing.sizes].sort((a, b) => a.maxWeightKg - b.maxWeightKg), [sizing])
  const [petId, setPetId] = useState<string | null>(null)
  const [sizeId, setSizeId] = useState<string | null>(null)
  const [style, setStyle] = useState<PortionStyle>(sizing.styles[0]?.id ?? 'GRAVY_RICE')
  const [trialUsed, setTrialUsed] = useState(false)
  const meals = mealOptions(sizing)
  const [mealsPerDay, setMealsPerDay] = useState(meals.includes(sizing.mealsPerDay) ? sizing.mealsPerDay : meals[meals.length - 1])
  const groups = product.addons ?? []
  const [picked, setPicked] = useState<string[]>(() => defaultPicks(product.addons))
  const canTrial = sizing.trial && !trialUsed
  // The plan picked when there's no trial: monthly if on sale, else the first plan offered.
  const defaultTerm: PlanTerm = sizing.terms.find((t) => t.id === 'MONTH')?.id ?? sizing.terms[0]?.id ?? 'MONTH'
  const [choice, setChoice] = useState<Choice>(sizing.trial ? 'TRIAL' : defaultTerm)

  // Start on the first pet's size.
  useEffect(() => {
    if (petId || pets.length === 0) return
    setPetId(pets[0].id)
    const fit = sizeForWeight(sizing, pets[0].weightKg)
    if (fit) setSizeId(fit.id)
  }, [pets, petId, sizing])

  useEffect(() => {
    if (!token) return
    subscriptionsApi
      .usedTrials(token)
      .then((r) => {
        if (r.usedProductIds.includes(product.id)) {
          setTrialUsed(true)
          setChoice((c) => (c === 'TRIAL' ? defaultTerm : c))
        }
      })
      .catch(() => {})
  }, [token, product.id])

  const pet = pets.find((p) => p.id === petId) ?? null
  const tooBig = pet ? !sizeForWeight(sizing, pet.weightKg) : false
  const size = sizes.find((s) => s.id === sizeId) ?? null
  // Not every size has to come in both styles.
  const styleOk = (st: PortionStyle) => !size || !!size.options[st]
  const activeStyle = styleOk(style) ? style : (sizing.styles.find((s) => styleOk(s.id))?.id ?? style)
  // Add-ons are priced per meal, by size.
  const chosen = chosenAddons(groups, picked, size?.id)
  const extra = addonsPrice(chosen)
  const missing = missingGroup(groups, picked)
  const day = size ? dayPrice(sizing, size, activeStyle, extra, mealsPerDay) : null
  // Each plan the owner offers (weekly, monthly, quarterly) with its price for this size.
  const plans = size
    ? sizing.terms.flatMap((t) => {
        const price = termPrice(sizing, size, activeStyle, t.id, extra, mealsPerDay)
        return price ? [{ term: t, price }] : []
      })
    : []
  const chosenPlan = plans.find((p) => p.term.id === choice)
  const total = !size || day == null ? null : choice === 'TRIAL' ? day + sizing.deliveryFeePerDay : (chosenPlan?.price.total ?? null)

  // Numbered steps, in the order customers choose: meals a day, size, (meal), then trial or plan.
  const stepMeals = 1
  const stepSize = meals.length > 1 ? 2 : 1
  const stepStyle = stepSize + 1
  const stepPlan = stepSize + (sizing.styles.length > 1 ? 2 : 1)

  // With only one style on sale, "With rice" reads better than "Gravy + rice".
  const styleName =
    sizing.styles.length === 1 && activeStyle === 'GRAVY_RICE' ? 'With rice' : sizing.styles.find((s) => s.id === activeStyle)?.label

  const pickPet = (p: Pet) => {
    setPetId(p.id)
    const fit = sizeForWeight(sizing, p.weightKg)
    if (fit) setSizeId(fit.id)
  }

  const go = () => {
    if (!size) return
    if (choice === 'TRIAL') {
      const portion = buildPortion(sizing, size, activeStyle, chosen, mealsPerDay)
      if (!portion) return
      addTrial(product, portion)
      pawBurst(document.activeElement)
      showToast(`${product.name} trial`, 'Added to your cart')
      navigate('/cart')
      return
    }
    const next = { product, sizeId: size.id, style: activeStyle, mealsPerDay, term: choice, addons: picked }
    if (!token) {
      navigate('/login', { state: { from: `/dish/${product.slug || product.id}` } })
      return
    }
    navigate('/subscribe-dish', { state: next })
  }


  return (
    <>
      <div className="flex items-center gap-2.5 bg-orange-50 border border-orange-100 rounded-2xl px-3 py-2.5 mb-4 text-xs text-cocoa/80">
        <GiPawPrint className="text-orange-500 shrink-0 animate-wiggle" size={18} aria-hidden />
        <span>
          <span className="font-bold text-cocoa">{stepPlan} quick steps:</span>{' '}
          {[meals.length > 1 && 'meals a day', "your furbaby's size", sizing.styles.length > 1 && 'meal', sizing.trial ? 'trial or plan' : 'plan'].filter(Boolean).join(', then ')}.
        </span>
      </div>

      {meals.length > 1 && (
        <section className="mb-5">
          <StepTitle n={stepMeals} title="Meals a day" />
          <div className={`grid gap-1 bg-gray-100 rounded-2xl p-1`} style={{ gridTemplateColumns: `repeat(${meals.length}, minmax(0, 1fr))` }}>
            {meals.map((n) => (
              <button
                key={n}
                onClick={() => setMealsPerDay(n)}
                aria-pressed={mealsPerDay === n}
                className={`py-2.5 rounded-xl text-sm font-bold transition-colors ${
                  mealsPerDay === n ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500'
                }`}
              >
                {mealsText(n)}
              </button>
            ))}
          </div>
          {mealsPerDay === 1 && (
            <p className="text-[11px] text-gray-500 mt-1.5">One meal a day suits furbabies who eat their other meal at home.</p>
          )}
        </section>
      )}

      <section className="mb-5">
        <StepTitle n={stepSize} title="Pick your furbaby's size" pulse={!size} />
        {pets.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-3">
            {pets.map((p) => (
              <button
                key={p.id}
                onClick={() => pickPet(p)}
                className={`text-sm px-3 py-1.5 rounded-full border font-semibold ${
                  p.id === petId ? 'bg-cocoa text-white border-cocoa' : 'bg-white text-gray-700 border-gray-200'
                }`}
              >
                <GiSittingDog className="inline-block align-[-0.125em]" aria-hidden /> {p.name} · {p.weightKg} kg
              </button>
            ))}
          </div>
        )}
        {pet && !tooBig && size && (
          <p className="text-xs text-gray-500 mb-2">
            {pet.name} is {pet.weightKg} kg, so we've picked {size.name}.
          </p>
        )}
        {tooBig && (
          <div className="flex items-start gap-2 bg-amber-50 border border-amber-100 text-amber-800 rounded-2xl px-3 py-2.5 mb-3 text-sm">
            <FiInfo className="mt-0.5 shrink-0" />
            <span>
              {pet!.name} is bigger than our largest size ({sizes[sizes.length - 1].maxWeightKg} kg).{' '}
              <a
                className="font-semibold underline"
                href={`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(`Hi! My furbaby ${pet!.name} is ${pet!.weightKg} kg. Can you make ${product.name} for them?`)}`}
                target="_blank"
                rel="noreferrer"
              >
                Message us on WhatsApp
              </a>{' '}
              and we'll portion it for them.
            </span>
          </div>
        )}
        <div className="flex flex-col gap-2" role="radiogroup" aria-label="Furbaby size">
          {sizes.map((s) => {
            const selected = s.id === sizeId
            const o = s.options[activeStyle] ?? Object.values(s.options)[0]
            const from = minWeight(sizing, s)
            return (
              <button
                key={s.id}
                role="radio"
                aria-checked={selected}
                onClick={() => setSizeId(s.id)}
                className={`flex items-center gap-3 text-left rounded-2xl border-2 px-3 py-2.5 transition-colors ${
                  selected ? 'border-orange-400 bg-orange-50' : 'border-gray-100 bg-white hover:border-orange-200'
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                    selected ? 'border-orange-500 bg-orange-500' : 'border-gray-300'
                  }`}
                >
                  {selected && <FiCheck size={12} className="text-cocoa" />}
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block font-bold text-gray-900 text-sm">{s.name}</span>
                  <span className="block text-xs text-gray-500">{from ? `${from}–${s.maxWeightKg} kg` : `Up to ${s.maxWeightKg} kg`}</span>
                </span>
                {o && (
                  <span className="text-right shrink-0">
                    <span key={mealsPerDay} className="block text-sm font-bold text-gray-900 animate-fade-in">
                      ₹{rupees(o.mealPrice * mealsPerDay + deliveryPerDay(sizing))}/day
                    </span>
                    <span className="block text-[11px] text-gray-500">
                      {mealsPerDay} × {grams(o.grams)}
                    </span>
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </section>

      {sizing.styles.length > 1 && (
        <section className="mb-5">
          <StepTitle n={stepStyle} title="Meal" />
          <div className="grid grid-cols-2 gap-1 bg-gray-100 rounded-2xl p-1">
            {sizing.styles.map((st) => (
              <button
                key={st.id}
                disabled={!styleOk(st.id)}
                onClick={() => setStyle(st.id)}
                aria-pressed={activeStyle === st.id}
                className={`py-2.5 rounded-xl text-sm font-bold transition-colors disabled:opacity-40 ${
                  activeStyle === st.id ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>
        </section>
      )}

      {groups.length > 0 && <AddonPicker groups={groups} picked={picked} onChange={setPicked} sizeId={size?.id} perMeal />}

      <section className="mb-5">
        <StepTitle n={stepPlan} title={sizing.trial ? 'Trial day or plan' : 'Plan'} />
        {!size ? (
          <p className="text-sm text-gray-500 bg-orange-50 rounded-2xl px-3 py-3">Pick your furbaby's size first to see prices.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {sizing.trial && (
              <PlanOption
                selected={choice === 'TRIAL'}
                disabled={!canTrial}
                onClick={() => setChoice('TRIAL')}
                title="Trial day"
                note={canTrial ? `${mealsText(mealsPerDay)}, one time only` : "You've had your trial"}
                price={day != null ? `₹${rupees(day + sizing.deliveryFeePerDay)}` : ''}
              />
            )}
            {plans.map(({ term, price }) => (
              <PlanOption
                key={term.id}
                selected={choice === term.id}
                onClick={() => setChoice(term.id)}
                title={term.label}
                badge={term.id !== 'WEEK' && term.discountPct ? `Save ${term.discountPct}%` : undefined}
                note={`${sizing.weeklyDelivery ? `${price.deliveries} weekly ${price.deliveries === 1 ? 'delivery' : 'deliveries'}, ${term.days * mealsPerDay} meals` : `Every day for ${term.days} days`}${term.discountPct ? ` · ${term.discountPct}% off the food` : ''}`}
                price={`₹${rupees(price.total)}`}
                sub={`about ₹${rupees(price.total / price.days)}/day`}
              />
            ))}
            <p className="text-[11px] text-gray-400">
              {sizing.weeklyDelivery
                ? 'Frozen meals delivered once a week. Pause or skip a week any time.'
                : 'Delivered fresh every morning. Pay on delivery by cash or UPI. Pause or skip days any time.'}
            </p>
          </div>
        )}
      </section>

      <div
        className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-100 px-5 py-4 z-20"
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 16px)' }}
      >
        <div className="max-w-sm md:max-w-lg mx-auto flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs text-gray-400 truncate">
              {!size
                ? 'Choose a size'
                : missing
                  ? `Choose ${missing.name.toLowerCase()}`
                  : [size.name, styleName, meals.length > 1 ? `${mealsText(mealsPerDay)}/day` : null, ...chosen.map((a) => a.name)].filter(Boolean).join(' · ')}
            </p>
            <p className="text-lg font-black text-gray-900">{total != null ? `₹${rupees(total)}` : '—'}</p>
          </div>
          <button
            disabled={!size || total == null || !product.isActive || !!missing || (choice === 'TRIAL' && !canTrial)}
            onClick={go}
            className="flex-1 max-w-[210px] bg-cocoa hover:bg-cocoa-soft disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold py-3.5 rounded-2xl transition-colors"
          >
            {choice === 'TRIAL' ? 'Add trial to cart' : `Subscribe ${(chosenPlan?.term.label ?? 'monthly').toLowerCase()}`}
          </button>
        </div>
      </div>
    </>
  )
}

/** A numbered step heading. The step waiting on the customer gets a soft pulse. */
function StepTitle({ n, title, pulse = false }: { n: number; title: string; pulse?: boolean }) {
  return (
    <div className="flex items-center gap-2 mb-2">
      <span
        className={`relative w-6 h-6 rounded-full bg-cocoa text-white text-[11px] font-black flex items-center justify-center shrink-0 ${pulse ? 'ring-4 ring-orange-200 animate-pulse' : ''}`}
      >
        {n}
      </span>
      <h2 className="font-display text-[15px] font-extrabold text-cocoa">{title}</h2>
    </div>
  )
}

function PlanOption(props: {
  selected: boolean
  disabled?: boolean
  onClick: () => void
  title: string
  note: string
  price: string
  sub?: string
  badge?: string
}) {
  return (
    <button
      disabled={props.disabled}
      onClick={props.onClick}
      aria-pressed={props.selected}
      className={`flex items-center gap-3 text-left rounded-2xl border-2 px-3 py-3 transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
        props.selected ? 'border-orange-400 bg-orange-50' : 'border-gray-100 bg-white hover:border-orange-200'
      }`}
    >
      <span className="flex-1 min-w-0">
        <span className="flex items-center gap-2">
          <span className="font-bold text-gray-900 text-sm">{props.title}</span>
          {props.badge && <span className="text-[10px] font-bold bg-green-100 text-green-700 px-2 py-0.5 rounded-full">{props.badge}</span>}
        </span>
        <span className="block text-xs text-gray-500">{props.note}</span>
      </span>
      <span className="text-right shrink-0">
        <span className="block text-sm font-black text-gray-900">{props.price}</span>
        {props.sub && <span className="block text-[11px] text-gray-500">{props.sub}</span>}
      </span>
    </button>
  )
}
