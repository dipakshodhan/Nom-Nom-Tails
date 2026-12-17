import { useNavigate } from 'react-router-dom'
import { FiAlertCircle, FiArrowRight } from 'react-icons/fi'
import { GiPawPrint } from 'react-icons/gi'
import { ALLERGEN_LABELS, DEFAULT_KCAL_PER_100G, type Recommendation } from '../lib/petPlan'
import { toRupees } from '../lib/money'
import { rupees } from '../lib/sizing'
import { WHATSAPP_NUMBER } from '../lib/serviceability'
import type { PetInput } from '../types'

/** Daily portion and the meal plan that suits a pet, shown after onboarding and on My pets. */
export default function PetRecommendation({ pet, rec, compact = false }: { pet: PetInput; rec: Recommendation; compact?: boolean }) {
  const navigate = useNavigate()
  const perMeal = rec.dish ? rec.dish.gramsPerMeal : Math.round(rec.grams / rec.meals / 10) * 10
  const allergyText = pet.allergies.map((a) => ALLERGEN_LABELS[a].toLowerCase()).join(', ')
  return (
    <div className="flex flex-col gap-3">
      <div className="relative overflow-hidden rounded-2xl bg-orange-500 kibble text-cocoa p-4">
        <span className="absolute -right-6 -top-6 w-20 h-20 rounded-full bg-peach/50" aria-hidden />
        <p className="relative brand-label text-[10px] mb-1">{pet.name}'s daily bowl</p>
        <div className="relative flex items-end gap-4">
          <div>
            <p className="font-display text-4xl leading-none">{rec.grams} g</p>
            <p className="text-xs mt-1">
              a day, as {rec.meals} meals of about {perMeal} g
            </p>
          </div>
          <div className="ml-auto text-right">
            <p className="font-display text-xl leading-none">{rec.kcal}</p>
            <p className="text-[11px]">kcal a day</p>
          </div>
        </div>
      </div>

      {rec.dish ? (
        <div className="bg-white rounded-2xl p-4 shadow-sm border border-orange-100">
          <p className="brand-label text-[10px] text-orange-700 mb-1 flex items-center gap-1">
            <GiPawPrint aria-hidden /> Our pick for {pet.name}
          </p>
          <div className="flex items-start gap-3">
            {rec.dish.product.imageUrl ? (
              <img src={rec.dish.product.imageUrl} alt="" className="w-14 h-14 rounded-xl object-cover shrink-0" />
            ) : null}
            <div className="min-w-0 flex-1">
              <p className="font-bold text-gray-900 leading-tight">{rec.dish.product.name}</p>
              <p className="text-xs text-gray-500 mt-0.5">
                {rec.dish.size.name} (up to {rec.dish.size.maxWeightKg} kg) · from ₹{rupees(rec.dish.perDay)}/day
                {pet.allergies.length > 0 ? ` · free of ${allergyText}` : ''}
              </p>
            </div>
          </div>
          {!compact && (
            <button
              onClick={() => navigate(`/dish/${rec.dish!.product.slug || rec.dish!.product.id}`, { state: { product: rec.dish!.product } })}
              className="mt-3 w-full bg-cocoa hover:bg-cocoa-soft text-white font-bold py-3 rounded-xl text-sm transition-colors flex items-center justify-center gap-2"
            >
              Try a day or pick a plan <FiArrowRight size={15} />
            </button>
          )}
        </div>
      ) : rec.plan ? (
        <div className="bg-white rounded-2xl p-4 shadow-sm border border-orange-100">
          <p className="brand-label text-[10px] text-orange-700 mb-1 flex items-center gap-1">
            <GiPawPrint aria-hidden /> Our pick for {pet.name}
          </p>
          <div className="flex items-start gap-3">
            {rec.plan.imageUrl ? (
              <img src={rec.plan.imageUrl} alt="" className="w-14 h-14 rounded-xl object-cover shrink-0" />
            ) : null}
            <div className="min-w-0 flex-1">
              <p className="font-bold text-gray-900 leading-tight">{rec.plan.name}</p>
              <p className="text-xs text-gray-500 mt-0.5">
                ₹{toRupees(rec.plan.price)}/month
                {pet.allergies.length > 0 ? ` · free of ${allergyText}` : ''}
              </p>
            </div>
          </div>
          {!compact && (
            <button
              onClick={() => navigate('/subscription-checkout', { state: { plan: rec.plan } })}
              className="mt-3 w-full bg-cocoa hover:bg-cocoa-soft text-white font-bold py-3 rounded-xl text-sm transition-colors flex items-center justify-center gap-2"
            >
              Start this plan <FiArrowRight size={15} />
            </button>
          )}
        </div>
      ) : (
        <div className="bg-white rounded-2xl p-4 shadow-sm border border-orange-100">
          <p className="font-bold text-gray-900 text-sm mb-1">No plan fits {pet.name} yet</p>
          <p className="text-xs text-gray-500 mb-3">
            {rec.noFit === 'allergy'
              ? `Our meals right now contain ${allergyText}. Message us and the kitchen can make a bowl without it.`
              : rec.noFit === 'size'
                ? `Our sizes go up to ${rec.biggestKg} kg. Message us and the kitchen will size a bowl for ${pet.name}.`
                : `Our daily meals are being updated. Message us and we'll help you pick a bowl for ${pet.name}.`}
          </p>
          <a
            href={`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(
              rec.noFit === 'allergy'
                ? `Hi! My furbaby ${pet.name} can't eat ${allergyText}. Can you make a meal plan without it?`
                : `Hi! My furbaby ${pet.name} weighs ${pet.weightKg} kg. Which meal plan suits them?`,
            )}`}
            target="_blank"
            rel="noreferrer"
            className="block text-center w-full bg-cocoa hover:bg-cocoa-soft text-white font-bold py-3 rounded-xl text-sm transition-colors"
          >
            Ask on WhatsApp
          </a>
        </div>
      )}

      {rec.avoid.length > 0 && !compact && (
        <div className="flex items-start gap-2 text-xs text-gray-600 bg-white rounded-2xl p-3 border border-gray-100">
          <FiAlertCircle size={14} className="text-orange-700 mt-0.5 shrink-0" />
          <div>
            {rec.avoid.map(({ id, name, allergens }) => (
              <p key={id}>
                Skip <strong>{name}</strong>: it has {allergens.map((a) => ALLERGEN_LABELS[a].toLowerCase()).join(', ')}.
              </p>
            ))}
          </div>
        </div>
      )}

      <p className="text-[11px] text-gray-400 leading-snug">
        {rec.dish
          ? `Portion from ${pet.name}'s weight (${rec.dish.size.name}: ${rec.dish.meals} × ${rec.dish.gramsPerMeal} g). Calories from age and activity`
          : `A starting guide from ${pet.name}'s weight, age and activity`}
        {rec.estimatedDensity ? `, assuming about ${DEFAULT_KCAL_PER_100G} kcal per 100 g of fresh food` : ''}. Check with your vet and
        adjust if {pet.name} gains or loses weight.
      </p>
    </div>
  )
}
