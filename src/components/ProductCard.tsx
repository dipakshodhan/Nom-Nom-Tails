import { FiChevronRight, FiMinus, FiPlus } from 'react-icons/fi'
import { GiPawPrint } from 'react-icons/gi'
import { Link, useViewTransitionState } from 'react-router-dom'
import FadeImage from './FadeImage'
import { useCart } from '../context/CartContext'
import { useToast } from '../context/ToastContext'
import { toRupees } from '../lib/money'
import { deliveryPerDay } from '../lib/sizing'
import { tap } from '../lib/haptics'
import { pawBurst } from '../lib/pawFx'
import type React from 'react'
import type { Product } from '../types'
import { FALLBACK_IMG, showFallbackImage } from '../lib/fallbackImage'

/**
 * A dish on the menu: the full square photo (owner photos are designed cards, so nothing is cropped),
 * a two-line name, short tags, and the price with one clear action. `featured` lays a lone dish out
 * wide: photo beside the details from tablet width up.
 */
export default function ProductCard({ product, featured = false }: { product: Product; featured?: boolean }) {
  const { items, addProductItem, updateQuantity, removeItem } = useCart()
  const { showToast } = useToast()
  const qty = items.find((i) => i.product?.id === product.id)?.quantity ?? 0
  const href = `/dish/${product.slug || product.id}`
  // While opening (or coming back from) this dish, its photo morphs into the dish page's photo.
  const morphing = useViewTransitionState(href)

  function add(e: React.MouseEvent<HTMLButtonElement>) {
    addProductItem(product)
    tap()
    pawBurst(e.currentTarget)
    showToast(product.name)
  }
  function increment() {
    tap(6)
    updateQuantity(product.id, qty + 1)
  }
  function decrement() {
    if (qty === 1) removeItem(product.id)
    else updateQuantity(product.id, qty - 1)
  }

  const tags = [
    product.sizing && 'Sized to weight',
    product.sizing?.trial && 'Try 1 day',
    !product.sizing && (product.ingredients?.length ?? 0) > 0 && 'See what\'s inside',
    (product.addons?.length ?? 0) > 0 && 'Add extras',
  ].filter(Boolean) as string[]

  const priceBlock = product.sizing ? (
    <span className="leading-none">
      <span className="block text-[10px] font-semibold text-gray-400 uppercase tracking-wide mb-0.5">From</span>
      <span className="font-display text-lg md:text-xl font-extrabold text-cocoa">₹{toRupees(product.price + deliveryPerDay(product.sizing))}</span>
      <span className="text-[11px] text-gray-500">/day</span>
    </span>
  ) : (
    <span className="font-display text-lg md:text-xl font-extrabold text-cocoa leading-none">₹{toRupees(product.price)}</span>
  )

  const action =
    product.sizing || product.addons?.length ? (
      // Priced by the furbaby's weight, or has add-ons: the size and extras are picked on the dish page.
      <Link
        to={href}
        state={{ product }}
        className="shrink-0 inline-flex items-center gap-1 bg-orange-500 hover:bg-orange-400 text-cocoa text-xs md:text-sm font-bold pl-3.5 pr-2.5 py-2 rounded-full shadow-sm shadow-orange-200 transition-[gap,background-color] hover:gap-1.5"
      >
        {product.sizing ? 'Pick size' : 'Customise'} <FiChevronRight size={15} />
      </Link>
    ) : qty === 0 ? (
      <button
        onClick={add}
        aria-label={`Add ${product.name} to cart`}
        className="shrink-0 inline-flex items-center gap-1 bg-orange-500 hover:bg-orange-400 text-cocoa text-xs md:text-sm font-bold px-3.5 py-2 rounded-full shadow-sm shadow-orange-200"
      >
        <FiPlus size={15} /> Add
      </button>
    ) : (
      <div className="shrink-0 flex items-center gap-2 bg-cocoa rounded-full p-1 animate-pop">
        <button onClick={decrement} aria-label="One less" className="w-7 h-7 flex items-center justify-center rounded-full bg-white/15 hover:bg-white/25">
          <FiMinus size={13} className="text-white" />
        </button>
        <span key={qty} className="text-white text-sm font-bold min-w-[16px] text-center animate-pop">{qty}</span>
        <button onClick={increment} aria-label="One more" className="w-7 h-7 flex items-center justify-center rounded-full bg-white/15 hover:bg-white/25">
          <FiPlus size={13} className="text-white" />
        </button>
      </div>
    )

  return (
    <article
      className={`lift group w-full bg-white rounded-3xl p-2 shadow-sm ring-1 ring-orange-100/70 flex ${
        featured ? 'flex-col sm:flex-row sm:items-stretch sm:gap-2' : 'flex-col'
      }`}
    >
      <Link
        to={href}
        state={{ product }}
        className={`relative block overflow-hidden rounded-2xl bg-orange-50 shrink-0 ${featured ? 'aspect-square sm:w-56 md:w-64' : 'aspect-square'}`}
        aria-label={`${product.name}: ingredients and details`}
      >
        {product.imageUrl ? (
          <FadeImage
            src={product.imageUrl}
            alt={product.name}
            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
            style={morphing ? { viewTransitionName: 'dish-hero' } : undefined}
            onError={showFallbackImage}
          />
        ) : (
          <img src={FALLBACK_IMG} alt="" className="w-full h-full object-cover" />
        )}
      </Link>
      <div className={`flex flex-col flex-1 min-w-0 ${featured ? 'px-2 pt-3 pb-1.5 sm:p-4' : 'px-1.5 pt-2.5 pb-1'}`}>
        <Link
          to={href}
          state={{ product }}
          className={`font-display font-extrabold text-cocoa leading-tight line-clamp-2 hover:text-orange-700 ${
            featured ? 'text-lg md:text-2xl' : 'text-[15px] md:text-base'
          }`}
          title={product.name}
        >
          {product.name}
        </Link>
        {product.description ? (
          <p className={`text-gray-500 mt-1 ${featured ? 'text-sm line-clamp-3' : 'text-xs line-clamp-2'}`}>{product.description}</p>
        ) : null}
        {tags.length > 0 && (
          <div className="flex flex-wrap gap-1 mt-2">
            {tags.slice(0, featured ? 3 : 1).map((t) => (
              <span key={t} className="inline-flex items-center gap-1 text-[10px] md:text-[11px] font-bold text-orange-700 bg-orange-50 border border-orange-100 px-2 py-0.5 rounded-full">
                <GiPawPrint size={9} aria-hidden /> {t}
              </span>
            ))}
          </div>
        )}
        <div className="flex items-end justify-between gap-2 mt-auto pt-3">
          {priceBlock}
          {action}
        </div>
      </div>
    </article>
  )
}
