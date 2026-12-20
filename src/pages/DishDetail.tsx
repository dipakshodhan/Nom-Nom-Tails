import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { FiAlertTriangle, FiArrowLeft, FiMinus, FiPlus } from 'react-icons/fi'
import { GiCookingPot, GiPawHeart, GiPawPrint, GiSittingDog } from 'react-icons/gi'
import { useAuth } from '../context/AuthContext'
import { useCart } from '../context/CartContext'
import { useToast } from '../context/ToastContext'
import { PetsApi, ProductsApi } from '../lib/api'
import { toRupees } from '../lib/money'
import { deliveryPerDay } from '../lib/sizing'
import { ALLERGEN_LABELS } from '../lib/petPlan'
import { WHATSAPP_NUMBER } from '../lib/serviceability'
import SizedDishPicker from '../components/SizedDishPicker'
import AddonPicker from '../components/AddonPicker'
import ImageCarousel from '../components/ImageCarousel'
import BenefitsList from '../components/BenefitsList'
import VetNote from '../components/VetNote'
import ShareButton from '../components/ShareButton'
import { pageUrl } from '../lib/share'
import { addonsPrice, chosenAddons, defaultPicks, lineId, missingGroup } from '../lib/addons'
import type { Dish, Nutrition, Pet, Product } from '../types'
import EmptyArt from '../components/EmptyArt'
import { pawBurst } from '../lib/pawFx'

const productsApi = new ProductsApi()
const petsApi = new PetsApi()

const NUTRITION_ROWS: { key: keyof Nutrition; label: string; unit: string }[] = [
  { key: 'kcalPer100g', label: 'Energy', unit: ' kcal/100 g' },
  { key: 'proteinPct', label: 'Protein', unit: '%' },
  { key: 'fatPct', label: 'Fat', unit: '%' },
  { key: 'fibrePct', label: 'Fibre', unit: '%' },
  { key: 'moisturePct', label: 'Moisture', unit: '%' },
]

/**
 * A dish or product with its ingredients, nutrition and why it's good for dogs. Opened by tapping
 * a card (with the item in router state) or by link (/dish/:id loads it from the API).
 */
export default function DishDetail() {
  const navigate = useNavigate()
  const { id } = useParams()
  const state = useLocation().state as { dish?: Dish; product?: Product } | null
  const [item, setItem] = useState<Dish | Product | null>(state?.dish ?? state?.product ?? null)
  const kind: 'dish' | 'product' = state?.dish ? 'dish' : 'product'
  const [notFound, setNotFound] = useState(false)
  const [pets, setPets] = useState<Pet[]>([])
  const { token } = useAuth()
  const { items, addItem, addProductItem, updateQuantity, removeItem } = useCart()
  const { showToast } = useToast()
  // Add-on option ids picked; required single-choice groups start on their first option.
  const [picked, setPicked] = useState<string[] | null>(null)

  // Always refresh from the API so ingredients are current, even when a card passed the item along.
  useEffect(() => {
    if (!id) return
    productsApi
      .get(id)
      .then((p) => setItem((prev) => (prev && kind === 'dish' ? { ...prev, ...p, imageUrl: p.imageUrl ?? '' } : p)))
      .catch(() => setNotFound((nf) => nf || !state?.dish))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  // Opened by an old id link: show the dish's readable web address instead.
  useEffect(() => {
    if (item?.slug && id && id !== item.slug && id === item.id) navigate(`/dish/${item.slug}`, { replace: true, state })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.slug, id])

  useEffect(() => {
    if (token) petsApi.list(token).then(setPets).catch(() => {})
  }, [token])

  useEffect(() => {
    if (picked == null && item?.addons) setPicked(defaultPicks(item.addons))
  }, [item, picked])

  if (notFound && !item) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center text-center px-6">
        <EmptyArt />
        <p className="font-bold text-gray-800">This dish isn't on the menu right now.</p>
        <button onClick={() => navigate('/')} className="mt-4 bg-cocoa text-white font-bold px-6 py-3 rounded-2xl">
          See the menu
        </button>
      </div>
    )
  }
  if (!item) return <div className="min-h-screen bg-gray-50"><div className="h-72 skeleton-shimmer" /></div>

  const groups = item.sizing ? [] : (item.addons ?? [])
  const picks = picked ?? []
  const chosen = chosenAddons(groups, picks)
  const missing = missingGroup(groups, picks)
  const unitPrice = item.price + addonsPrice(chosen)
  // Each add-on choice is its own cart line, so the counter follows the add-ons picked now.
  const line = lineId(kind === 'dish' ? { dish: item as Dish, addons: chosen } : { product: item as Product, addons: chosen })
  const qty = items.find((i) => lineId(i) === line)?.quantity ?? 0
  const add = () => {
    if (kind === 'dish') addItem({ ...item, imageUrl: item.imageUrl ?? '' }, chosen)
    else addProductItem(item as Product, chosen)
    pawBurst(document.activeElement)
    showToast(chosen.length ? `${item.name} · ${chosen.map((a) => a.name).join(', ')}` : item.name)
  }
  const increment = () => updateQuantity(line, qty + 1)
  const decrement = () => (qty === 1 ? removeItem(line) : updateQuantity(line, qty - 1))

  const ingredients = item.ingredients ?? []
  const allergens = item.allergens ?? []
  const nutrition = NUTRITION_ROWS.filter((r) => typeof item.nutrition?.[r.key] === 'number')
  const photos = item.images?.length ? item.images : item.imageUrl ? [{ url: item.imageUrl, alt: '' }] : []
  const hasDetails = ingredients.length > 0 || nutrition.length > 0 || !!item.benefits
  const petWarnings = pets
    .map((p) => ({ pet: p, hits: p.allergies.filter((a) => allergens.includes(a)) }))
    .filter((w) => w.hits.length > 0)

  return (
    <div className="min-h-screen bg-gray-100 flex justify-center">
      <div className="w-full max-w-sm md:max-w-lg bg-gray-50 relative">
        <div className="relative">
          <div style={{ viewTransitionName: 'dish-hero' }}>
          <ImageCarousel
            images={photos}
            name={item.name}
            className={photos.length > 1 ? 'aspect-square max-h-[32rem] w-full' : 'h-72 w-full'}
          />
          </div>
          {photos.length <= 1 && <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent" />}
          <button
            onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/'))}
            className="absolute top-4 left-4 w-9 h-9 bg-white/90 backdrop-blur-sm rounded-full flex items-center justify-center shadow-md"
            aria-label="Back"
          >
            <FiArrowLeft size={18} className="text-gray-800" />
          </button>
          <ShareButton
            className="absolute top-4 right-4"
            label={`Share ${item.name}`}
            share={{
              url: pageUrl(`/dish/${item.slug || item.id}`),
              title: `${item.name} | Nom Nom Tails`,
              text: `${item.name}: fresh, home-cooked food for furbabies from Nom Nom Tails 🐾`,
            }}
          />
        </div>
        {/* Several photos are often designed cards with text near the edges, so the sheet doesn't cover them. */}
        <div className={`bg-white relative z-10 px-5 pt-6 pb-32 ${photos.length > 1 ? '' : 'rounded-t-3xl -mt-5'}`}>
          <div className="flex items-start justify-between gap-3 mb-3">
            <h1 className="font-display text-[1.7rem] font-extrabold text-cocoa leading-[1.05] flex-1">{item.name}</h1>
            {item.sizing ? (
              <span className="text-right flex-shrink-0 rounded-2xl bg-cocoa text-white px-3 py-1.5 shadow-md shadow-cocoa/20">
                <span className="block text-[10px] uppercase tracking-[0.14em] font-extrabold text-orange-300">from</span>
                <span className="text-xl font-black">₹{toRupees(item.price + deliveryPerDay(item.sizing))}</span>
                <span className="text-xs text-white/70">/day</span>
              </span>
            ) : (
              <span className="flex-shrink-0 rounded-2xl bg-cocoa text-white text-xl font-black px-3 py-1.5 shadow-md shadow-cocoa/20">₹{toRupees(item.price)}</span>
            )}
          </div>
          <p className="text-gray-500 text-sm leading-relaxed mb-4 whitespace-pre-line">{item.description}</p>
          {/* Same compact promise strip as home: brand icon squares, one line each. */}
          <ul className="grid grid-cols-3 divide-x divide-orange-100 bg-orange-50/60 rounded-2xl ring-1 ring-orange-100 py-2.5 mb-5">
            {[
              { icon: <GiPawPrint size={18} />, text: 'Made for furbabies' },
              { icon: <GiCookingPot size={18} />, text: item.sizing?.weeklyDelivery ? 'Delivered weekly' : 'Cooked fresh daily' },
              item.isCommunityMeal
                ? { icon: <GiSittingDog size={18} />, text: 'Feeds a streetie' }
                : { icon: <GiPawHeart size={18} />, text: '5% feeds streeties' },
            ].map((p) => (
              <li key={p.text} className="flex flex-col items-center text-center gap-1.5 px-1.5">
                <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-orange-400 to-orange-500 text-white flex items-center justify-center shadow-md shadow-orange-200" aria-hidden>
                  {p.icon}
                </span>
                <span className="text-[11px] font-bold leading-tight text-cocoa">{p.text}</span>
              </li>
            ))}
          </ul>
          {!item.isActive && (
            <p className="inline-block text-xs bg-red-50 text-red-500 px-3 py-1 rounded-full border border-red-100 font-medium -mt-2 mb-5">Currently unavailable</p>
          )}

          {item.sizing && <SizedDishPicker product={item as Product} pets={pets} />}

          {groups.length > 0 && <AddonPicker groups={groups} picked={picks} onChange={setPicked} />}

          {petWarnings.map(({ pet, hits }) => (
            <div key={pet.id} className="flex items-start gap-2 bg-red-50 border border-red-100 text-red-700 rounded-2xl px-3 py-2.5 mb-4 text-sm">
              <FiAlertTriangle size={16} className="mt-0.5 shrink-0" />
              <span>
                Contains {hits.map((a) => ALLERGEN_LABELS[a].toLowerCase()).join(' and ')}, which you told us {pet.name} is allergic to.
              </span>
            </div>
          ))}

          {item.benefits ? <BenefitsList text={item.benefits} /> : null}

          {ingredients.length > 0 && (
            <section className="mb-5">
              <h2 className="brand-label text-[11px] text-gray-500 mb-2">What's inside</h2>
              <div className="flex flex-wrap gap-2">
                {ingredients.map((ing) => (
                  <span key={ing} className="text-sm bg-white border border-gray-200 text-gray-700 px-3 py-1.5 rounded-full">
                    {ing}
                  </span>
                ))}
              </div>
            </section>
          )}

          {nutrition.length > 0 && (
            <section className="mb-5">
              <h2 className="brand-label text-[11px] text-gray-500 mb-2">Nutrition</h2>
              <div className="grid grid-cols-4 gap-2">
                {nutrition.map((r) => (
                  <div key={r.key} className={`bg-orange-50 rounded-2xl px-1 py-3 text-center ${r.key === 'kcalPer100g' ? 'col-span-4' : ''}`}>
                    <p className="font-display text-xl text-gray-900 leading-none">
                      {item.nutrition![r.key]}
                      <span className="text-xs font-sans text-gray-500">{r.unit}</span>
                    </p>
                    <p className="text-[11px] text-gray-500 mt-1">{r.label}</p>
                  </div>
                ))}
              </div>
              {nutrition.some((r) => r.key !== 'kcalPer100g') && <p className="text-[11px] text-gray-400 mt-1.5">Percentages as fed.</p>}
            </section>
          )}

          {allergens.length > 0 && (
            <p className="text-xs text-gray-500 mb-5">
              <span className="font-semibold text-gray-700">Contains:</span> {allergens.map((a) => ALLERGEN_LABELS[a]).join(', ')}
            </p>
          )}

          {/* Pet food only. Weight-sized dishes are always pet food, even when ticked "Feeds community dogs"
              (that tick only counts orders towards the dogs-fed meter). */}
          {(item.sizing || !item.isCommunityMeal) && <VetNote />}

          {!hasDetails && (
            <div className="bg-orange-50 border border-orange-100 rounded-2xl p-4 text-sm text-gray-600">
              We're adding the full ingredient list and nutrition for this dish.{' '}
              <a
                className="font-semibold text-orange-700 underline"
                href={`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(`Hi! What goes into ${item.name}?`)}`}
                target="_blank"
                rel="noreferrer"
              >
                Ask us on WhatsApp
              </a>{' '}
              in the meantime.
            </div>
          )}
        </div>
        {!item.sizing && (
        <div
          className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-100 px-5 py-4 z-20"
          style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 16px)' }}
        >
          <div className="max-w-sm md:max-w-lg mx-auto flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs text-gray-400 truncate">{missing ? `Choose ${missing.name.toLowerCase()}` : chosen.length ? `With ${chosen.map((a) => a.name).join(', ')}` : 'Total'}</p>
              <p className="text-lg font-black text-gray-900">
                ₹{toRupees(unitPrice * Math.max(qty, 1))}
                {qty > 1 && <span className="text-sm font-normal text-gray-400 ml-1">× {qty}</span>}
              </p>
            </div>
            {qty === 0 ? (
              <button
                disabled={!item.isActive || !!missing}
                onClick={add}
                className="flex-1 max-w-[200px] bg-cocoa hover:bg-cocoa-soft disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold py-3.5 rounded-2xl transition-colors flex items-center justify-center gap-2"
              >
                <FiPlus size={16} /> Add to Cart
              </button>
            ) : (
              <div className="flex items-center gap-3 bg-cocoa rounded-2xl px-4 py-3">
                <button
                  onClick={decrement}
                  className="w-7 h-7 flex items-center justify-center rounded-full bg-white/20 hover:bg-white/30 transition-colors"
                  aria-label="One less"
                >
                  <FiMinus size={14} className="text-white" />
                </button>
                <span className="text-white font-black text-lg min-w-[24px] text-center">{qty}</span>
                <button
                  onClick={increment}
                  className="w-7 h-7 flex items-center justify-center rounded-full bg-white/20 hover:bg-white/30 transition-colors"
                  aria-label="One more"
                >
                  <FiPlus size={14} className="text-white" />
                </button>
              </div>
            )}
          </div>
        </div>
        )}
      </div>
    </div>
  )
}
