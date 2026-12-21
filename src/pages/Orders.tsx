import { GiPawPrint } from 'react-icons/gi'
import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { FiFileText, FiPackage, FiRotateCcw, FiSearch } from 'react-icons/fi'
import PageHero from '../components/PageHero'
import EmptyArt from '../components/EmptyArt'
import { useReorder } from '../hooks/useReorder'
import PayOnlineButton from '../components/PayOnlineButton'
import { useAuth } from '../context/AuthContext'
import { OrdersApi } from '../lib/api'
import { toRupees } from '../lib/money'
import { orderItemSubject, type Order } from '../types'

const ordersApi = new OrdersApi()

const FILTERS = [
  { key: 'ALL', label: 'All' },
  { key: 'PENDING', label: 'Awaiting payment' },
  { key: 'CONFIRMED', label: 'Processing' },
  { key: 'IN_DELIVERY', label: 'On the Way' },
  { key: 'DELIVERED', label: 'Delivered' },
  { key: 'CANCELLED', label: 'Cancelled' },
]

const STATUS_STYLES: Record<string, { label: string; className: string }> = {
  PENDING: { label: 'Awaiting payment', className: 'text-amber-600 bg-amber-50 border-amber-200' },
  CONFIRMED: { label: 'Processing', className: 'text-blue-600 bg-blue-50 border-blue-200' },
  READY_FOR_DELIVERY: { label: 'Ready', className: 'text-purple-600 bg-purple-50 border-purple-200' },
  IN_DELIVERY: { label: 'On the Way', className: 'text-orange-700 bg-orange-50 border-orange-200' },
  DELIVERED: { label: 'Delivered', className: 'text-green-600 bg-green-50 border-green-200' },
  CANCELLED: { label: 'Cancelled', className: 'text-red-500 bg-red-50 border-red-200' },
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
}

function orderNumber(id: string) {
  return id.replace('ord', '').toUpperCase().slice(0, 8)
}

function OrderCard({ order, onReorder, busy, onPaid, onCancel }: { order: Order; onReorder: (o: Order) => void; busy: boolean; onPaid: () => void; onCancel: (o: Order) => void }) {
  const settledPending = order.status === 'PENDING' && order.settlement?.status === 'SETTLED'
  const status = settledPending
    ? { label: 'Awaiting confirmation', className: STATUS_STYLES.PENDING.className }
    : (STATUS_STYLES[order.status] ?? { label: order.status, className: 'text-gray-500 bg-gray-50 border-gray-200' })
  const qty = order.items.reduce((sum, i) => sum + i.quantity, 0)
  const awaitingPayment = order.status === 'PENDING' && order.settlement?.status !== 'SETTLED'
  return (
    <div className="bg-white rounded-3xl ring-1 ring-orange-100 shadow-sm p-4 border border-gray-50">
      <div className="flex justify-between items-start mb-2">
        <div>
          <p className="text-xs text-gray-400">Order no.</p>
          <p className="font-bold text-gray-800 text-sm">{orderNumber(order.id)}</p>
        </div>
        <p className="text-xs text-gray-400">{formatDate(order.createdAt)}</p>
      </div>
      <div className="border-t border-dashed border-gray-100 my-2.5" />
      <div className="grid grid-cols-2 gap-y-1.5 text-sm mb-3">
        <div>
          <span className="text-xs text-gray-400">Items: </span>
          <span className="font-medium text-gray-700">{order.items.map((i) => orderItemSubject(i).name).join(', ')}</span>
        </div>
        <div className="text-right">
          <span className="text-xs text-gray-400">Qty: </span>
          <span className="font-semibold text-gray-800">{qty}</span>
        </div>
        <div>
          <span className="text-xs text-gray-400">Delivery: </span>
          <span className="font-medium text-gray-700">{formatDate(order.deliveryDate)}</span>
        </div>
        <div className="text-right">
          <span className="text-xs text-gray-400">Total: </span>
          <span className="font-bold text-gray-900">
            {order.settlement?.totalAmount == null ? '—' : `₹${toRupees(order.settlement.totalAmount)}`}
          </span>
        </div>
      </div>
      {order.communityMeals && (
        <p className="text-xs text-orange-700 font-semibold mb-2">
          <GiPawPrint className="inline-block align-[-0.125em]" aria-hidden /> Feeding {order.communityMeals.count} community dog{order.communityMeals.count === 1 ? '' : 's'} (₹{toRupees(order.communityMeals.amount)})
        </p>
      )}
      {awaitingPayment && (
        <div className="bg-amber-50 border border-amber-100 rounded-xl px-3 py-2 mb-3 text-xs text-amber-800">
          {order.invoice
            ? 'Please pay the invoice by UPI. We confirm your order as soon as the payment comes in.'
            : "We'll WhatsApp you an invoice with a UPI QR code shortly. Your order is confirmed once it's paid."}
        </div>
      )}
      {awaitingPayment && (
        <PayOnlineButton
          kind="order"
          id={order.id}
          amount={(order.settlement?.totalAmount ?? 0) - (order.settlement?.paidAmount ?? 0)}
          onPaid={onPaid}
          className="mb-3"
        />
      )}
      {awaitingPayment && !order.settlement?.paidAmount && (
        <button onClick={() => onCancel(order)} className="block text-xs font-semibold text-gray-500 underline mb-3">
          Cancel this order
        </button>
      )}
      {order.invoice && (
        <a
          href={order.invoice.url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1.5 text-xs font-semibold text-orange-700 mb-3"
        >
          <FiFileText size={13} /> Invoice {order.invoice.number}
        </a>
      )}
      <div className="flex items-center justify-between">
        <button
          onClick={() => onReorder(order)}
          disabled={busy}
          className="flex items-center gap-1.5 px-4 py-1.5 bg-cocoa hover:bg-cocoa-soft disabled:opacity-60 rounded-full text-sm font-semibold text-white transition-colors"
        >
          {busy ? <span className="loading loading-spinner loading-xs" /> : <FiRotateCcw size={13} />} Reorder
        </button>
        <span className={`text-xs font-semibold px-3 py-1 rounded-full border ${status.className}`}>{status.label}</span>
      </div>
    </div>
  )
}

export default function Orders() {
  const location = useLocation()
  const { token } = useAuth()
  const initial = (location.state as { filter?: string } | null)?.filter
  const [filter, setFilter] = useState(initial && FILTERS.some((f) => f.key === initial) ? initial : 'ALL')
  const [search, setSearch] = useState('')
  const [showSearch, setShowSearch] = useState(false)
  const [orders, setOrders] = useState<Order[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const { reorder, busy } = useReorder()

  // After paying online the order shows as paid and confirmed (the server already moved it).
  const reload = () => {
    if (token) ordersApi.listMine(token).then(setOrders).catch(() => {})
  }
  const cancel = async (o: Order) => {
    if (!token || !window.confirm('Cancel this order? Nothing is due once it’s cancelled.')) return
    try {
      await ordersApi.cancel(token, o.id)
      reload()
    } catch (e) {
      window.alert(e instanceof Error ? e.message : 'Could not cancel. Please message us on WhatsApp.')
    }
  }

  useEffect(() => {
    if (!token) {
      setLoading(false)
      return
    }
    ordersApi
      .listMine(token)
      .then(setOrders)
      .catch(() => setError('Failed to load orders.'))
      .finally(() => setLoading(false))
  }, [token])

  const q = search.toLowerCase()
  const visible = orders.filter((o) => {
    const matchesFilter = filter === 'ALL' || o.status === filter
    const matchesSearch =
      !search || orderNumber(o.id).toLowerCase().includes(q) || o.items.some((i) => orderItemSubject(i).name.toLowerCase().includes(q))
    return matchesFilter && matchesSearch
  })

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-lg md:max-w-2xl mx-auto px-4">
        <PageHero
          wide
          back="/profile"
          eyebrow="Order history"
          title="My orders"
          sub="Track, pay and reorder in a tap."
          right={
            <button
              onClick={() => setShowSearch(!showSearch)}
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
              aria-label="Search orders"
            >
              <FiSearch size={17} />
            </button>
          }
        >
          {showSearch && (
            <input
              type="text"
              placeholder="Search by order ID or dish name..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              autoFocus
              className="mt-3 w-full bg-white/10 border border-white/15 placeholder:text-white/50 text-white rounded-xl px-3 py-2 text-sm outline-none focus:border-orange-400 transition-colors animate-pop"
            />
          )}
        </PageHero>
        <div className="sticky top-0 z-10 -mx-4 px-4 pt-3 pb-2 bg-gray-50/85 backdrop-blur-lg flex gap-2 overflow-x-auto scrollbar-hide">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={`flex-shrink-0 px-4 py-1.5 rounded-full text-sm font-bold transition-colors ${
                filter === f.key ? 'bg-cocoa text-white shadow-md shadow-cocoa/20' : 'bg-white text-gray-500 ring-1 ring-orange-100 hover:bg-orange-50'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>
      <div className="max-w-lg md:max-w-2xl mx-auto px-4 pt-2 pb-4 flex flex-col gap-3">
        {loading ? (
          <div className="flex justify-center py-20">
            <div className="w-8 h-8 border-4 border-orange-500 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <FiPackage size={48} className="text-gray-200 mb-4" />
            <p className="text-gray-500 font-medium">{error}</p>
            <button onClick={() => window.location.reload()} className="mt-4 text-orange-700 font-medium text-sm">
              Retry
            </button>
          </div>
        ) : visible.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <EmptyArt />
            <p className="text-gray-800 font-bold">No orders found</p>
            <p className="text-gray-400 text-sm mt-1">
              {filter === 'ALL' ? 'Place your first order from the Home tab' : 'Try selecting a different filter'}
            </p>
            {filter !== 'ALL' && (
              <button onClick={() => setFilter('ALL')} className="mt-4 text-orange-700 font-medium text-sm">
                Clear filter
              </button>
            )}
          </div>
        ) : (
          visible.map((o) => <OrderCard key={o.id} order={o} onReorder={reorder} busy={busy === o.id} onPaid={reload} onCancel={cancel} />)
        )}
      </div>
    </div>
  )
}
