import { GiBowlOfRice } from 'react-icons/gi'
import type React from 'react'
import { useState } from 'react'
import { FiCheck, FiChevronDown, FiChevronRight } from 'react-icons/fi'
import { Link } from 'react-router-dom'
import FadeImage from './FadeImage'
import { toRupees } from '../lib/money'
import type { MealPlan } from '../types'
import { showFallbackImage, FALLBACK_IMG } from '../lib/fallbackImage'

interface Props {
  plan: MealPlan
  isSubscribed?: boolean
  onSubscribe: (plan: MealPlan) => void
}

export default function MealPlanCard({ plan, isSubscribed = false, onSubscribe }: Props) {
  const [showMeals, setShowMeals] = useState(false)
  const [fullText, setFullText] = useState(false)
  // Long write-ups start as three lines with a "Read more", so cards stay easy to scan.
  const long = (plan.description?.length ?? 0) > 160
  return (
    <div className="lift group bg-white rounded-2xl md:rounded-3xl shadow-sm overflow-hidden">
      <div className="relative overflow-hidden">
        <FadeImage
          src={plan.imageUrl || FALLBACK_IMG}
          alt={plan.name}
          className="w-full h-44 md:h-52 object-cover group-hover:scale-105"
          onError={showFallbackImage}
        />
        {plan.dishes.length > 0 && (
          <span className="absolute top-3 right-3 bg-black/50 text-white text-xs font-semibold px-2.5 py-1 rounded-full backdrop-blur-sm">
            {plan.dishes.length} dish{plan.dishes.length > 1 ? 'es' : ''}
          </span>
        )}
      </div>
      <div className="p-4">
        <div className="flex justify-between items-start mb-1">
          <h3 className="font-bold text-gray-800 text-base">{plan.name}</h3>
          <span className="text-orange-700 font-bold text-sm">
            ₹{toRupees(plan.price)}
            <span className="text-gray-400 font-normal text-xs">/mo</span>
          </span>
        </div>
        <p className={`text-gray-500 text-sm ${long ? 'mb-1' : 'mb-3'} ${long && !fullText ? 'line-clamp-3' : ''}`}>{plan.description}</p>
        {long && (
          <button onClick={() => setFullText((v) => !v)} className="text-xs font-bold text-orange-700 hover:underline mb-3">
            {fullText ? 'Show less' : 'Read more'}
          </button>
        )}
        {plan.dishes.length > 0 && (
          <div className="flex flex-wrap gap-1 mb-3">
            {plan.dishes.slice(0, 3).map((d) => (
              <span key={d.id} className="text-xs bg-orange-50 text-orange-700 px-2 py-0.5 rounded-full border border-orange-100">
                {d.name}
              </span>
            ))}
            {plan.dishes.length > 3 && (
              <span className="text-xs text-gray-400 px-1 py-0.5">+{plan.dishes.length - 3} more</span>
            )}
          </div>
        )}
        {plan.dishes.length > 0 && (
          <button
            onClick={() => setShowMeals((v) => !v)}
            className="w-full flex items-center justify-center gap-1.5 text-sm text-orange-700 font-semibold py-2 rounded-xl border border-orange-100 bg-orange-50 hover:bg-orange-100 transition-colors mb-3"
          >
            <FiChevronDown size={15} className={`transition-transform duration-300 ${showMeals ? 'rotate-180' : ''}`} />
            {showMeals ? 'Hide meals' : 'See meals'}
          </button>
        )}
        {showMeals && (
          <div className="flex flex-col gap-2 mb-3">
            {plan.dishes.map((d, i) => (
              <Link
                to={`/dish/${d.dishId}`}
                key={d.id}
                className="stagger flex items-center gap-3 bg-gray-50 hover:bg-orange-50 rounded-xl p-2.5 transition-colors"
                style={{ '--i': i } as React.CSSProperties}
              >
                {d.imageUrl ? (
                  <img
                    src={d.imageUrl}
                    alt={d.name}
                    className="w-12 h-12 rounded-lg object-cover flex-shrink-0"
                    onError={showFallbackImage}
                  />
                ) : (
                  <div className="w-12 h-12 rounded-lg bg-orange-100 flex items-center justify-center flex-shrink-0 text-xl"><GiBowlOfRice size={22} className="text-orange-700" aria-hidden /></div>
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-gray-800 truncate">{d.name}</p>
                  {d.description && <p className="text-xs text-gray-400 truncate">{d.description}</p>}
                </div>
                <FiChevronRight size={14} className="text-gray-300 shrink-0" />
              </Link>
            ))}
          </div>
        )}
        {isSubscribed ? (
          <div className="animate-pop w-full flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-bold bg-green-50 text-green-600 border border-green-200">
            <FiCheck size={15} strokeWidth={3} /> Subscribed
          </div>
        ) : (
          <button
            onClick={() => onSubscribe(plan)}
            className="w-full bg-cocoa hover:bg-cocoa-soft text-white font-bold py-3 rounded-xl text-sm transition-colors shadow-sm shadow-cocoa/15 hover:shadow-lg hover:shadow-cocoa/20"
          >
            Subscribe Now
          </button>
        )}
      </div>
    </div>
  )
}
