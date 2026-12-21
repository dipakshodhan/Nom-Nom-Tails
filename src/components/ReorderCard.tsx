import { GiBowlOfRice } from 'react-icons/gi'
import { FiRotateCcw } from 'react-icons/fi'
import { useReorder } from '../hooks/useReorder'
import { toRupees } from '../lib/money'
import { orderItemSubject, type Order } from '../types'

/** "Reorder last bowl" on the home page: the last order's items, back in the cart in one tap. */
export default function ReorderCard({ order }: { order: Order }) {
  const { reorder, busy } = useReorder()
  const first = order.items[0]
  const subject = first.dish ?? first.product
  const image = subject?.imageUrl
  const names = order.items.map((i) => `${i.quantity} × ${orderItemSubject(i).name}`).join(', ')
  const total = order.items.reduce((sum, i) => sum + orderItemSubject(i).price * i.quantity, 0)
  const when = new Date(order.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
  return (
    <div className="flex items-center gap-3 bg-white rounded-2xl p-3 shadow-sm border border-orange-100 mb-4 md:mb-6 md:max-w-xl animate-fade-up">
      {image ? (
        <img src={image} alt="" className="w-14 h-14 rounded-xl object-cover shrink-0" />
      ) : (
        <div className="w-14 h-14 rounded-xl bg-orange-50 flex items-center justify-center text-2xl shrink-0"><GiBowlOfRice size={26} className="text-orange-700" aria-hidden /></div>
      )}
      <div className="flex-1 min-w-0">
        <p className="brand-label text-[11px] text-orange-700">Your last bowl · {when}</p>
        <p className="text-sm font-semibold text-gray-800 truncate">{names}</p>
        <p className="text-xs text-gray-400">₹{toRupees(total)} at the time</p>
      </div>
      <button
        onClick={() => reorder(order)}
        disabled={busy === order.id}
        className="shrink-0 flex items-center gap-1.5 bg-cocoa hover:bg-cocoa-soft disabled:opacity-60 text-white text-sm font-bold px-4 py-2.5 rounded-full transition-colors"
      >
        {busy === order.id ? <span className="loading loading-spinner loading-xs" /> : <FiRotateCcw size={14} />}
        Reorder
      </button>
    </div>
  )
}
