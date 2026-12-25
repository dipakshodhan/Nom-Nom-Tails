import { GiPawPrint } from 'react-icons/gi'
import { useEffect, useMemo, useState, type ChangeEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { FiAward, FiBriefcase, FiCalendar, FiCheck, FiChevronDown, FiChevronUp, FiCreditCard, FiGift, FiHeart, FiHome, FiLoader, FiMapPin, FiNavigation, FiPackage, FiPlus, FiTag, FiX } from 'react-icons/fi'
import PayOnlineButton from '../components/PayOnlineButton'
import PinLocation, { hasPin } from '../components/PinLocation'
import AddressField, { emptyAddress, validateAddress } from '../components/AddressField'
import PincodeStatus from '../components/PincodeStatus'
import { buildWeeks, CalendarLegend, currentMonth, MonthNav, RadioDot, toDateString } from '../components/CalendarParts'
import { useAuth } from '../context/AuthContext'
import { shownLinePrice, useCart } from '../context/CartContext'
import { useAddresses } from '../hooks/useAddresses'
import { formatAddress } from '../lib/addressStore'
import { ApiError, CampaignsApi, MeApi, OrdersApi } from '../lib/api'
import { reverseGeocodeAddress } from '../lib/geocode'
import { kindnessFromOrders } from '../lib/kindness'
import { drawKindnessBadge } from '../lib/kindnessBadge'
import { toRupees } from '../lib/money'
import { rupees } from '../lib/sizing'
import { addonsText, lineId } from '../lib/addons'
import { cleanPincode, usePincodeCheck } from '../lib/serviceability'
import { STREETIE_MEAL_ALT, STREETIE_MEAL_PHOTO_TIGHT } from '../lib/streetieMeal'
import type { AddressInput, AddressType, Campaign, CommunityMealOffer, CouponCheck, DishAvailability, Rewards } from '../types'
import Puppy from '../components/Puppy'
import PageHero from '../components/PageHero'
import { pawConfetti } from '../lib/pawFx'
import MealsTicker from '../components/MealsTicker'

/** Orders placed before midnight (India time) are delivered from the next day. */
const MIN_LEAD_DAYS = 1
/** Same limit as the server (MAX_DAYS_AHEAD in routes/customer.ts). */
const MAX_DAYS_AHEAD = 60
/** Today in India (IST), as a local-midnight Date, so the calendar's cut-off is the same everywhere. */
function todayInIndia() {
  const [y, m, d] = new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10).split('-').map(Number)
  return new Date(y, m - 1, d)
}
const MONTHLY_GOAL = 5000

const ordersApi = new OrdersApi()
const campaignsApi = new CampaignsApi()
const meApi = new MeApi()

const ADDRESS_TYPES: Record<AddressType, { label: string; icon: ReactNode }> = {
  HOME: { label: 'Home', icon: <FiHome size={12} /> },
  WORK: { label: 'Work', icon: <FiBriefcase size={12} /> },
  OTHER: { label: 'Other', icon: <FiMapPin size={12} /> },
}

export default function Checkout() {
  const navigate = useNavigate()
  const { items, totalPrice, deliveryFee, clearCart } = useCart()
  /** A trial day of a sized dish is one delivery only. */
  const hasTrial = items.some((i) => i.portion)
  const { token } = useAuth()
  const { addresses, addAddress, editAddress } = useAddresses()

  const [step, setStep] = useState<'details' | 'success'>('details')
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null)
  const [addingAddress, setAddingAddress] = useState(false)
  const [form, setForm] = useState<AddressInput>(emptyAddress)
  const [formErrors, setFormErrors] = useState<Record<string, string>>({})
  const [showAllAddresses, setShowAllAddresses] = useState(false)
  const [locating, setLocating] = useState(false)
  /** Chosen delivery dates (YYYY-MM-DD); each becomes its own order. */
  const [selections, setSelections] = useState<string[]>([])
  const [cursor, setCursor] = useState(currentMonth)
  const [placing, setPlacing] = useState(false)
  const [error, setError] = useState('')
  const [orderId, setOrderId] = useState('')
  const [placedDates, setPlacedDates] = useState<string[]>([])
  const [campaigns, setCampaigns] = useState<Campaign[]>([])
  const [campaignId, setCampaignId] = useState<string | null>(null)
  const [pastKindness, setPastKindness] = useState(0)
  const [pastOrderCount, setPastOrderCount] = useState(0)
  const [thisOrderKindness, setThisOrderKindness] = useState(0)
  const [couponInput, setCouponInput] = useState('')
  const [coupon, setCoupon] = useState<CouponCheck | null>(null)
  const [couponError, setCouponError] = useState('')
  const [checkingCoupon, setCheckingCoupon] = useState(false)
  const [rewards, setRewards] = useState<Rewards | null>(null)
  const [useCredit, setUseCredit] = useState(true)
  const [availability, setAvailability] = useState<DishAvailability[]>([])
  const [mealOffer, setMealOffer] = useState<CommunityMealOffer | null>(null)
  /** "Feed a community dog": meals added to the first order. */
  const [meals, setMeals] = useState(0)
  const [placedMeals, setPlacedMeals] = useState(0)

  const campaign = campaigns.find((c) => c.id === campaignId) ?? null
  const deliveryCount = Math.max(1, selections.length)
  // One discount, on the first order: a coupon, or else a friend's welcome gift. Credit then covers what it can.
  const discountPaise = placedDates.length > 0 ? 0 : coupon ? coupon.discount : Math.min(rewards?.welcomeDiscount ?? 0, totalPrice)
  const discountLabel = coupon ? `Coupon ${coupon.code}` : 'Welcome gift from a friend'
  const creditBalance = rewards?.creditBalance ?? 0
  const perDelivery = totalPrice + deliveryFee
  const creditPaise = useCredit ? Math.min(creditBalance, perDelivery * deliveryCount - discountPaise) : 0
  // Community dog meals go on the first order, once (not again if placing is retried after an error).
  const mealCount = mealOffer?.enabled && placedDates.length === 0 ? meals : 0
  const mealsPaise = mealCount * (mealOffer?.price ?? 0)
  const grandTotal =
    toRupees(perDelivery * deliveryCount - discountPaise - creditPaise + mealsPaise) + (campaign ? toRupees(campaign.costAmount) : 0)
  const kindness = Math.round((totalPrice / 100) * 0.05)
  const campaignRupees = campaign ? toRupees(campaign.costAmount) : 0

  const weeks = useMemo(() => {
    const today = todayInIndia()
    return buildWeeks(cursor, (date) => {
      const daysAway = Math.round((date.getTime() - today.getTime()) / 86400000)
      return {
        date,
        dateStr: toDateString(date),
        isClosed: daysAway < MIN_LEAD_DAYS || daysAway > MAX_DAYS_AHEAD,
        isToday: daysAway === 0,
      }
    })
  }, [cursor])

  /** Dates where a dish in the cart has fewer portions left than the cart needs. */
  const soldOut = (dateStr: string) =>
    items.some((item) => {
      const thing = item.dish ?? item.product
      const a = thing && availability.find((x) => x.productId === thing.id)
      return !!a && a.dailyCapacity - (a.booked[dateStr] ?? 0) < item.quantity
    })

  useEffect(() => {
    ordersApi.availability().then(setAvailability).catch(() => {})
    ordersApi.communityMeal().then(setMealOffer).catch(() => {})
  }, [])

  useEffect(() => {
    if (hasTrial) setSelections((sel) => sel.slice(0, 1))
  }, [hasTrial])

  // Drop picked dates that turn out to be sold out.
  useEffect(() => {
    if (availability.length) setSelections((sel) => sel.filter((d) => !soldOut(d)))
  }, [availability, items])

  const applyCoupon = async () => {
    const code = couponInput.trim().toUpperCase()
    if (!code) return
    if (!token) {
      navigate('/login', { state: { from: '/checkout' } })
      return
    }
    setCheckingCoupon(true)
    setCouponError('')
    try {
      setCoupon(await ordersApi.checkCoupon(token, code, totalPrice))
    } catch (err) {
      setCoupon(null)
      setCouponError(err instanceof Error ? err.message : 'This coupon code is not valid.')
    } finally {
      setCheckingCoupon(false)
    }
  }

  useEffect(() => {
    if (!token) return
    campaignsApi.list(token).then(setCampaigns).catch(() => {})
    meApi.rewards(token).then(setRewards).catch(() => {})
    ordersApi
      .listMine(token)
      .then((orders) => {
        const { total, count } = kindnessFromOrders(orders)
        setPastKindness(total)
        setPastOrderCount(count)
      })
      .catch(() => {})
  }, [token])

  const activeAddressId = selectedAddressId ?? addresses[0]?.id ?? null
  const activeAddress = addresses.find((a) => a.id === activeAddressId) ?? null
  // The pincode we're about to deliver to: the one being typed in a new address, or the chosen saved address's.
  const deliveryPin = addingAddress ? form.pin : (addresses.find((a) => a.id === activeAddressId)?.pin ?? '')
  const pinState = usePincodeCheck(deliveryPin)
  const outOfArea = !addingAddress && !!activeAddressId && pinState.status !== 'serviceable'

  const setField = (key: keyof AddressInput) => (e: ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }))

  const useGps = () => {
    if (!('geolocation' in navigator)) return
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude } = pos.coords
        try {
          const g = await reverseGeocodeAddress(latitude, longitude)
          // The customer asked for their current location, so GPS values replace the address
          // fields; anything GPS can't tell us is left as the customer typed it.
          setForm((f) => ({
            ...f,
            lat: latitude,
            lng: longitude,
            line1: g.line1 || f.line1,
            line2: g.line2 || f.line2,
            city: g.city || f.city,
            state: g.state || f.state,
            pin: g.pin || f.pin,
          }))
        } catch {
          setForm((f) => ({ ...f, lat: latitude, lng: longitude }))
        }
        setLocating(false)
      },
      () => setLocating(false),
      { enableHighAccuracy: true, timeout: 8000 },
    )
  }

  const saveNewAddress = async () => {
    const errors = validateAddress(form)
    setFormErrors(errors)
    if (Object.keys(errors).length > 0) return
    let created
    try {
      created = await addAddress(form)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save this address. Please try again.')
      return
    }
    setError('')
    setSelectedAddressId(created.id)
    setAddingAddress(false)
    setForm(emptyAddress())
    setFormErrors({})
  }

  const placeOrder = async () => {
    const address = addresses.find((a) => a.id === activeAddressId)
    if (!address) {
      setError('Please select or add a delivery address.')
      return
    }
    if (pinState.status !== 'serviceable') {
      setError("We don't deliver to this address's pincode yet. Please choose an address in our delivery area.")
      return
    }
    if (selections.length === 0) {
      setError('Please select at least one delivery date.')
      return
    }
    if (!token) {
      navigate('/login', { state: { from: '/checkout' } })
      return
    }
    setError('')
    setPlacing(true)
    try {
      let firstId = orderId
      const dates = [...placedDates]
      for (const deliveryDate of selections) {
        const order = await ordersApi.create(token, {
          items: items.map((i) => ({
            dishId: i.dish?.id,
            productId: i.product?.id,
            quantity: i.quantity,
            ...(i.portion ? { portion: { sizeId: i.portion.sizeId, style: i.portion.style, mealsPerDay: i.portion.mealsPerDay } } : {}),
            ...(i.addons?.length ? { addons: i.addons.map((a) => a.id) } : {}),
          })),
          deliveryDate,
          addressId: address.id,
          // The coupon goes on the first order only; credit is used up order by order.
          ...(coupon && dates.length === 0 ? { couponCode: coupon.code } : {}),
          ...(useCredit && creditBalance > 0 ? { useCredit: true } : {}),
          ...(dates.length === 0 && mealCount > 0 ? { communityMeals: mealCount } : {}),
        })
        if (dates.length === 0 && mealCount > 0) setPlacedMeals(mealCount)
        firstId ||= order.id
        dates.push(deliveryDate)
        // Remember placed orders, so trying again after an error doesn't place them twice.
        setOrderId(firstId)
        setPlacedDates([...dates])
        setSelections((s) => s.filter((d) => d !== deliveryDate))
      }
      let gave = 0
      if (campaignId) {
        try {
          await campaignsApi.contribute(token, campaignId)
          gave = campaignRupees
        } catch {
          /* contribution failures don't block the order */
        }
      }
      setOrderId(firstId)
      setThisOrderKindness(kindness * dates.length + gave + Math.round(toRupees(mealsPaise)))
      clearCart()
      setStep('success')
      pawConfetti()
    } catch (err) {
      if (err instanceof ApiError && err.code === 'INVALID_COUPON') {
        setCoupon(null)
        setCouponError(err.message)
      }
      if (err instanceof ApiError && err.code === 'SOLD_OUT') ordersApi.availability().then(setAvailability).catch(() => {})
      setError(err instanceof Error ? err.message : 'Failed to place order. Try again.')
    } finally {
      setPlacing(false)
    }
  }

  if (step === 'success') {
    const totalRaised = pastKindness + thisOrderKindness
    const percent = Math.min(100, Math.round((totalRaised / MONTHLY_GOAL) * 100))

    const shareBadge = async () => {
      const blob = await drawKindnessBadge({
        totalRaised,
        thisOrder: thisOrderKindness,
        percent,
        ordersMade: pastOrderCount + 1,
      })
      if (blob) {
        const file = new File([blob], 'kindness-badge.png', { type: 'image/png' })
        if (navigator.canShare?.({ files: [file] })) {
          try {
            await navigator.share({
              files: [file],
              title: 'My kindness badge',
              text: `I just raised ₹${totalRaised} to feed community dogs! #NomNomTails`,
            })
            return
          } catch {
            /* fall through to download */
          }
        }
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = 'kindness-badge.png'
        a.click()
        URL.revokeObjectURL(url)
        return
      }
      const text = `I just contributed ₹${thisOrderKindness} to feed community dogs through Nom Nom Tails! #NomNomTails`
      if (navigator.share) await navigator.share({ text }).catch(() => {})
    }

    return (
      <div className="min-h-screen bg-orange-50">
        <div className="max-w-sm mx-auto flex flex-col">
          <div className="flex flex-col items-center pt-12 pb-6 px-4">
            <div className="relative mb-3">
              <Puppy size={120} excited title="Happy puppy" />
              <span className="absolute -right-1 top-2 w-9 h-9 rounded-full bg-green-500 flex items-center justify-center shadow-lg ring-4 ring-orange-50 animate-pop">
                <FiCheck size={18} className="text-white" strokeWidth={3} />
              </span>
            </div>
            <h2 className="text-2xl font-black text-gray-900 mb-1">Order received</h2>
            <span className="text-xs font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-full px-3 py-1 mb-2">
              Awaiting payment
            </span>
            <p className="text-gray-500 text-sm mb-0.5 text-center">
              Delivery on{' '}
              {placedDates
                .slice()
                .sort()
                .map((d) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }))
                .join(', ')}
            </p>
            <p className="text-gray-400 text-xs font-mono">Order ID: {orderId.slice(0, 12)}…</p>
          </div>
          <div className="mx-4 mb-5 bg-white rounded-2xl p-4 shadow-sm">
            <p className="text-sm font-bold text-gray-900 mb-2">What happens next</p>
            <ol className="text-sm text-gray-600 space-y-1.5 list-decimal list-inside">
              <li>We WhatsApp you an invoice with a UPI QR code.</li>
              <li>Pay by UPI (any app: GPay, PhonePe, Paytm).</li>
              <li>We confirm your order and start cooking.</li>
            </ol>
            {placedDates.length === 1 && orderId && (
              <PayOnlineButton kind="order" id={orderId} className="mt-3" onPaid={() => navigate('/orders')} />
            )}
          </div>
          <div
            className="mx-4 rounded-3xl overflow-hidden mb-5"
            style={{ background: 'linear-gradient(145deg, #3b2a22 0%, #4a3328 60%, #5e3c2a 100%)' }}
          >
            <div className="p-5">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-11 h-11 bg-orange-500 rounded-xl flex items-center justify-center text-xl flex-shrink-0"><GiPawPrint size={22} className="text-white" aria-hidden /></div>
                <div>
                  <p className="font-bold text-white text-sm">Your kindness meter</p>
                  <p className="text-xs text-orange-300">You just made a difference</p>
                </div>
              </div>
              <MealsTicker variant="dark" className="mb-4" />
              <p className="text-xs text-orange-300 mb-1.5">
                Total impact: ₹{totalRaised.toLocaleString('en-IN')} raised ({percent}% to monthly goal)
              </p>
              <div className="w-full h-2.5 rounded-full overflow-hidden mb-4" style={{ background: 'rgba(255,255,255,0.1)' }}>
                <div
                  className="h-full bg-orange-500 rounded-full"
                  style={{ width: `${percent}%`, transition: 'width 1.2s ease-out' }}
                />
              </div>
              <div className="grid grid-cols-2 gap-2 mb-4">
                {[
                  { label: 'Total raised', value: `₹${totalRaised.toLocaleString('en-IN')}`, color: 'text-orange-400' },
                  { label: 'Orders made', value: String(pastOrderCount + 1), color: 'text-amber-400' },
                ].map((s) => (
                  <div key={s.label} className="rounded-xl p-2.5 text-center" style={{ background: 'rgba(255,255,255,0.07)' }}>
                    <p className={`text-sm font-black ${s.color}`}>{s.value}</p>
                    <p className="text-[10px] text-orange-400/70 mt-0.5">{s.label}</p>
                  </div>
                ))}
              </div>
              <div className="rounded-xl p-3" style={{ background: 'rgba(255,255,255,0.07)' }}>
                <p className="text-xs text-orange-100 leading-relaxed">
                  <GiPawPrint className="inline-block align-[-0.125em] text-orange-400" aria-hidden /> <span className="text-orange-400 font-bold">Your ₹{thisOrderKindness} from this order</span>
                  {placedMeals > 0
                    ? ` feeds ${placedMeals} community dog${placedMeals === 1 ? '' : 's'} a fresh meal once it's paid. Thank you.`
                    : ' helps fund care for community dogs in Bengaluru once it’s paid. Thank you.'}
                </p>
              </div>
            </div>
          </div>
          <div className="px-4 flex flex-col gap-3">
            <button
              onClick={shareBadge}
              className="w-full flex items-center justify-center gap-2 border-2 border-orange-500 text-orange-700 font-bold py-4 rounded-2xl text-sm transition-colors hover:bg-orange-50"
            >
              <FiAward aria-hidden /> Share my kindness badge
            </button>
            <button
              onClick={() => navigate('/orders')}
              className="w-full flex items-center justify-center gap-2 bg-cocoa hover:bg-cocoa-soft text-white font-bold py-4 rounded-2xl transition-colors text-sm"
            >
              <FiPackage aria-hidden /> Track my order
            </button>
          </div>
        </div>
      </div>
    )
  }

  const visibleAddresses = showAllAddresses || addresses.length <= 2 ? addresses : addresses.slice(0, 2)

  return (
    <div className="max-w-lg md:max-w-2xl mx-auto px-4 pb-8">
      <PageHero wide back="/cart" className="mb-4" eyebrow="Almost there" title="Checkout" sub="Address, delivery day, then pay." />

      {/* Delivery address */}
      <div className="bg-white rounded-3xl ring-1 ring-orange-100 shadow-sm mb-4 overflow-hidden">
        <div className="px-4 pt-4 pb-2 border-b border-gray-50 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FiMapPin size={16} className="text-orange-700" />
            <h3 className="font-display font-extrabold text-cocoa text-base">Delivery address</h3>
          </div>
          {addresses.length > 0 && (
            <button onClick={() => navigate('/profile/address')} className="text-xs text-orange-700 font-semibold">
              Manage
            </button>
          )}
        </div>
        <div className="divide-y divide-gray-50">
          {visibleAddresses.map((addr) => {
            const selected = addr.id === activeAddressId
            const type = ADDRESS_TYPES[addr.type]
            return (
              <button
                key={addr.id}
                onClick={() => {
                  setSelectedAddressId(addr.id)
                  setAddingAddress(false)
                }}
                className={`w-full text-left px-4 py-4 transition-colors ${selected ? 'bg-orange-50' : 'hover:bg-gray-50'}`}
              >
                <div className="flex items-start gap-3">
                  <div className="mt-0.5">
                    <RadioDot selected={selected} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded-full ${
                          selected ? 'bg-orange-500 text-cocoa' : 'bg-gray-100 text-gray-500'
                        }`}
                      >
                        {type.icon} {type.label}
                      </span>
                      <span className="text-sm font-bold text-gray-800 truncate">{addr.fullName}</span>
                      <span className="text-xs text-gray-400">{addr.phone}</span>
                    </div>
                    <p className="text-xs text-gray-500 leading-relaxed">{formatAddress(addr)}</p>
                    {selected && pinState.status === 'serviceable' && (
                      <div className="mt-3">
                        <span className="inline-block bg-orange-500 text-cocoa text-xs font-bold px-4 py-1.5 rounded-lg tracking-wide">
                          Deliver here
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </button>
            )
          })}
          {!addingAddress && activeAddressId && pinState.status !== 'idle' && (
            <div className="px-4 py-3 bg-white" aria-live="polite">
              <PincodeStatus state={pinState} />
            </div>
          )}
          {!addingAddress && activeAddress && token && !hasPin(activeAddress) && (
            <div className="px-4 pb-3 bg-white">
              <PinLocation address={activeAddress} onPin={(id, lat, lng) => editAddress(id, { lat, lng })} />
            </div>
          )}
          {addresses.length > 2 && (
            <button
              onClick={() => setShowAllAddresses((v) => !v)}
              className="w-full flex items-center justify-center gap-1 py-3 text-xs text-gray-400 hover:text-gray-600 transition-colors"
            >
              {showAllAddresses ? (
                <>
                  <FiChevronUp size={13} /> Show less
                </>
              ) : (
                <>
                  <FiChevronDown size={13} /> {addresses.length - 2} more address{addresses.length - 2 > 1 ? 'es' : ''}
                </>
              )}
            </button>
          )}
          {!addingAddress && (
            <button
              onClick={() => {
                setAddingAddress(true)
                setSelectedAddressId(null)
              }}
              className="w-full flex items-center gap-3 px-4 py-4 text-left hover:bg-gray-50 transition-colors"
            >
              <div className="w-5 h-5 rounded-full border-2 border-gray-300 flex-shrink-0 flex items-center justify-center">
                <FiPlus size={10} className="text-gray-400" />
              </div>
              <span className="text-sm font-semibold text-orange-700">Add new address</span>
            </button>
          )}
          {addingAddress && (
            <div className="px-4 py-4 bg-orange-50">
              <div className="flex items-center gap-3 mb-4">
                <RadioDot selected />
                <span className="text-sm font-bold text-gray-800">Add new address</span>
              </div>
              <div className="flex gap-2 mb-4">
                {(Object.keys(ADDRESS_TYPES) as AddressType[]).map((t) => (
                  <button
                    key={t}
                    onClick={() => setForm((f) => ({ ...f, type: t }))}
                    className={`flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                      form.type === t ? 'bg-orange-500 text-cocoa border-orange-500' : 'bg-white text-gray-500 border-gray-200'
                    }`}
                  >
                    {ADDRESS_TYPES[t].icon} {ADDRESS_TYPES[t].label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={useGps}
                disabled={locating}
                className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl border border-orange-200 bg-orange-50 text-orange-700 text-xs font-semibold mb-1 disabled:opacity-60"
              >
                {locating ? <FiLoader size={13} className="animate-spin" /> : <FiNavigation size={13} />}
                {locating ? 'Detecting…' : 'Use current GPS location'}
                {form.lat && <span className="ml-auto text-green-600 font-normal">✓ Located</span>}
              </button>
              <div className="flex flex-col gap-3">
                <div className="grid grid-cols-2 gap-3">
                  <AddressField label="Full Name" value={form.fullName} onChange={setField('fullName')} placeholder="Name" error={formErrors.fullName} />
                  <AddressField label="Phone" value={form.phone} onChange={setField('phone')} placeholder="Phone" type="tel" error={formErrors.phone} />
                </div>
                <AddressField label="Address Line 1" value={form.line1} onChange={setField('line1')} placeholder="House no, Street, Area" error={formErrors.line1} />
                <AddressField label="Address Line 2 (optional)" value={form.line2} onChange={setField('line2')} placeholder="Landmark" />
                <div className="grid grid-cols-3 gap-3">
                  <AddressField label="City" value={form.city} onChange={setField('city')} placeholder="City" error={formErrors.city} />
                  <AddressField label="State" value={form.state} onChange={setField('state')} placeholder="State" error={formErrors.state} />
                  <AddressField
                    label="PIN"
                    value={form.pin}
                    onChange={(e) => setForm((f) => ({ ...f, pin: cleanPincode(e.target.value) }))}
                    placeholder="560092"
                    inputMode="numeric"
                    maxLength={6}
                    autoComplete="postal-code"
                    error={formErrors.pin}
                  />
                </div>
                <div aria-live="polite">
                  <PincodeStatus state={pinState} compact />
                </div>
              </div>
              <div className="flex gap-3 mt-4">
                <button
                  onClick={() => {
                    setAddingAddress(false)
                    setForm(emptyAddress())
                    setFormErrors({})
                  }}
                  className="flex-1 border border-gray-200 bg-white text-gray-600 font-semibold py-2.5 rounded-xl text-sm"
                >
                  Cancel
                </button>
                <button
                  onClick={saveNewAddress}
                  className="flex-1 bg-cocoa hover:bg-cocoa-soft text-white font-bold py-2.5 rounded-xl text-sm transition-colors tracking-wide"
                >
                  Save &amp; deliver here
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Delivery date & time */}
      <div className="bg-white rounded-2xl pt-4 pb-4 shadow-sm mb-4">
        <h3 className="text-sm font-semibold text-gray-800 mb-3 px-4 flex items-center gap-2">
          <FiCalendar size={15} className="text-orange-700" /> Delivery date
        </h3>
        <p className="text-xs text-gray-400 px-4 -mt-2 mb-3">
          {hasTrial ? 'Pick the day for your trial delivery.' : 'Tap one or more dates. Each date is a separate delivery.'} Order before 12 am
          and we deliver from the next day.
        </p>
        <div className="px-4">
          <MonthNav cursor={cursor} onChange={setCursor} />
          {weeks.map((week, wi) => (
            <div key={wi} className="grid grid-cols-7">
              {week.map((cell, ci) => {
                if (!cell) return <div key={ci} />
                const { date, dateStr, isClosed } = cell
                const selected = selections.includes(dateStr)
                const full = !isClosed && soldOut(dateStr)
                const disabled = isClosed || full
                return (
                  <button
                    key={ci}
                    disabled={disabled}
                    aria-pressed={selected}
                    title={full ? 'Sold out for this day' : undefined}
                    onClick={() =>
                      setSelections((s) =>
                        s.includes(dateStr) ? s.filter((d) => d !== dateStr) : hasTrial ? [dateStr] : [...s, dateStr].sort(),
                      )
                    }
                    className={`relative flex items-center justify-center mx-auto my-0.5 w-9 h-9 rounded-full text-sm font-medium transition-colors
                        ${
                          selected
                            ? 'bg-orange-500 text-cocoa'
                            : disabled
                              ? 'text-gray-200 cursor-not-allowed'
                              : 'text-gray-700 hover:bg-orange-50 hover:text-orange-700'
                        }`}
                  >
                    {date.getDate()}
                    {full && <span className="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-red-400" />}
                    {selected && (
                      <span className="absolute -top-0.5 -right-0.5 w-3 h-3 bg-white border-2 border-orange-500 rounded-full" />
                    )}
                  </button>
                )
              })}
            </div>
          ))}
          <CalendarLegend lastLabel="Unavailable" />
          {availability.length > 0 && items.some((i) => availability.some((a) => a.productId === (i.dish ?? i.product)?.id)) && (
            <p className="text-[11px] text-gray-400 mt-2 flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-red-400 inline-block" /> Days marked red are sold out for a dish in your cart.
            </p>
          )}
        </div>
      </div>

      {/* Order summary */}
      <div className="bg-white rounded-2xl p-4 shadow-sm mb-4">
        <h3 className="font-display font-extrabold text-cocoa text-base mb-3">Order summary</h3>
        <div className="flex flex-col gap-2">
          {items.map((item) => {
            const thing = item.dish ?? item.product!
            return (
              <div key={lineId(item)} className="flex justify-between text-sm">
                <span className="text-gray-600">
                  {thing.name} × {item.quantity}
                  {item.addons?.length ? <span className="block text-xs text-orange-700">+ {addonsText(item.addons)}</span> : null}
                  {item.portion && (
                    <span className="block text-xs text-gray-400">
                      Trial day · {item.portion.sizeName} · {item.portion.styleLabel} · {item.portion.mealsPerDay} × {Math.round(item.portion.mealGrams)} g
                    </span>
                  )}
                </span>
                <span className="font-medium text-gray-800">₹{rupees(shownLinePrice(item, items))}</span>
              </div>
            )
          })}
          {deliveryCount > 1 && (
            <div className="flex justify-between text-sm">
              <span className="text-gray-600">× {deliveryCount} deliveries</span>
              <span className="font-medium text-gray-800">₹{rupees(perDelivery * deliveryCount)}</span>
            </div>
          )}
          {discountPaise > 0 && (
            <div className="flex justify-between text-sm text-green-700">
              <span>{discountLabel}</span>
              <span className="font-medium">−₹{rupees(discountPaise)}</span>
            </div>
          )}
          {creditPaise > 0 && (
            <div className="flex justify-between text-sm text-green-700">
              <span>Referral credit</span>
              <span className="font-medium">−₹{rupees(creditPaise)}</span>
            </div>
          )}
          {mealCount > 0 && (
            <div className="flex justify-between text-sm">
              <span className="text-gray-600">Feed a community dog × {mealCount}</span>
              <span className="font-medium text-gray-800">₹{rupees(mealsPaise)}</span>
            </div>
          )}
          {campaign && (
            <div className="flex justify-between text-sm">
              <span className="text-gray-600">{campaign.name} (kindness)</span>
              <span className="font-medium text-gray-800">₹{campaignRupees}</span>
            </div>
          )}
          <div className="flex justify-between font-bold text-gray-900">
            <span>Total</span>
            <span>₹{grandTotal.toLocaleString('en-IN')}</span>
          </div>
        </div>
      </div>

      {/* Coupon and credit */}
      <div className="bg-white rounded-2xl p-4 shadow-sm mb-4">
        <h3 className="font-semibold text-gray-800 mb-3 text-sm flex items-center gap-2">
          <FiTag size={15} className="text-orange-700" /> Coupon
        </h3>
        {coupon ? (
          <div className="flex items-center justify-between gap-3 bg-green-50 border border-green-200 rounded-xl px-3 py-2.5">
            <div>
              <p className="text-sm font-black tracking-wider text-green-800">{coupon.code}</p>
              <p className="text-xs text-green-700">
                {coupon.label} · −₹{rupees(coupon.discount)}
                {selections.length > 1 ? ' on your first delivery' : ''}
              </p>
            </div>
            <button
              onClick={() => {
                setCoupon(null)
                setCouponInput('')
              }}
              className="p-1.5 rounded-full hover:bg-green-100 text-green-800"
              aria-label="Remove coupon"
            >
              <FiX size={16} />
            </button>
          </div>
        ) : (
          <div className="flex gap-2">
            <input
              value={couponInput}
              onChange={(e) => {
                setCouponInput(e.target.value.toUpperCase().replace(/\s/g, ''))
                setCouponError('')
              }}
              onKeyDown={(e) => e.key === 'Enter' && applyCoupon()}
              aria-label="Coupon code"
              placeholder="Enter code"
              maxLength={30}
              autoCapitalize="characters"
              className="flex-1 min-w-0 px-3 py-2.5 border border-gray-200 rounded-xl text-sm uppercase tracking-wider outline-none focus:border-orange-400"
            />
            <button
              onClick={applyCoupon}
              disabled={!couponInput.trim() || checkingCoupon}
              className="px-4 rounded-xl bg-cocoa text-white text-sm font-bold disabled:opacity-50"
            >
              {checkingCoupon ? '…' : 'Apply'}
            </button>
          </div>
        )}
        {couponError && <p className="text-xs text-red-600 mt-2">{couponError}</p>}
        {!coupon && (rewards?.welcomeDiscount ?? 0) > 0 && placedDates.length === 0 && (
          <p className="text-xs text-green-700 mt-2"><FiGift className="inline-block align-[-0.125em]" aria-hidden /> A friend invited you: ₹{rupees(Math.min(rewards!.welcomeDiscount, totalPrice))} off this order.</p>
        )}
        {creditBalance > 0 && (
          <label className="flex items-center justify-between gap-3 mt-3 pt-3 border-t border-gray-100 cursor-pointer">
            <span className="text-sm text-gray-700">
              Use my referral credit <span className="text-xs text-gray-400">(₹{rupees(creditBalance)} available)</span>
            </span>
            <input
              type="checkbox"
              checked={useCredit}
              onChange={(e) => setUseCredit(e.target.checked)}
              className="toggle toggle-sm toggle-warning"
            />
          </label>
        )}
      </div>

      {/* Kindness contribution */}
      <div className="bg-orange-50 border border-orange-200 rounded-2xl p-4 mb-4">
        <div className="flex items-center gap-2 mb-2">
          <GiPawPrint size={18} className="text-orange-700" aria-hidden />
          <h3 className="text-sm font-bold text-orange-700">Your kindness contribution</h3>
        </div>
        <div className="flex items-baseline gap-1 mb-0.5">
          <span className="text-2xl font-black text-gray-900">₹{kindness}</span>
          <span className="text-xs text-gray-500">from this order, feeding community dogs</span>
        </div>
        <p className="text-[11px] text-gray-400 mt-0.5">5% of every order helps feed community dogs, at no extra charge</p>
        {pastKindness > 0 && (
          <p className="text-xs text-orange-700 font-bold mt-2">You've raised ₹{pastKindness.toLocaleString('en-IN')} total</p>
        )}
      </div>

      {/* Feed a community dog */}
      {mealOffer?.enabled && placedDates.length === 0 && (
        <CommunityMealPicker price={mealOffer.price} count={meals} onChange={setMeals} />
      )}

      {/* Campaigns */}
      {campaigns.length > 0 && (
        <div className="bg-white rounded-3xl ring-1 ring-orange-100 shadow-sm mb-4 overflow-hidden">
          <div className="px-4 pt-4 pb-3 border-b border-gray-50 flex items-center gap-2">
            <FiHeart size={16} className="text-orange-700" />
            <h3 className="font-display font-extrabold text-cocoa text-base">Support a Cause</h3>
          </div>
          <div className="divide-y divide-gray-50">
            <button
              onClick={() => setCampaignId(null)}
              className={`w-full text-left px-4 py-3 flex items-center gap-3 transition-colors ${
                campaignId === null ? 'bg-orange-50' : 'hover:bg-gray-50'
              }`}
            >
              <RadioDot selected={campaignId === null} />
              <span className="text-sm text-gray-500">No, thanks</span>
            </button>
            {campaigns.map((c) => {
              const selected = campaignId === c.id
              const raised = toRupees(c.summary.totalRaised)
              const cost = toRupees(c.costAmount)
              const pct = Math.min(100, cost > 0 ? Math.round((raised / cost) * 100) : 0)
              return (
                <button
                  key={c.id}
                  onClick={() => setCampaignId(c.id)}
                  className={`w-full text-left px-4 py-3 flex items-start gap-3 transition-colors ${
                    selected ? 'bg-orange-50' : 'hover:bg-gray-50'
                  }`}
                >
                  <div className="mt-0.5">
                    <RadioDot selected={selected} />
                  </div>
                  {c.imageUrl ? (
                    <img src={c.imageUrl} alt={c.name} className="w-10 h-10 rounded-xl object-cover flex-shrink-0" />
                  ) : (
                    <div className="w-10 h-10 rounded-xl bg-orange-50 flex items-center justify-center flex-shrink-0 text-xl"><GiPawPrint size={20} className="text-orange-700" aria-hidden /></div>
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-bold text-gray-800 truncate">{c.name}</p>
                      <span className="text-xs font-bold text-orange-700 flex-shrink-0">+₹{rupees(c.costAmount)}</span>
                    </div>
                    {c.description && <p className="text-xs text-gray-500 mt-0.5 line-clamp-1">{c.description}</p>}
                    <div className="mt-1.5 w-full h-1 bg-gray-100 rounded-full overflow-hidden">
                      <div className="h-full bg-orange-400 rounded-full" style={{ width: `${pct}%` }} />
                    </div>
                    <p className="text-[10px] text-gray-400 mt-0.5">
                      ₹{raised} raised · {c.summary.successfulContributionCount} supporter
                      {c.summary.successfulContributionCount === 1 ? '' : 's'}
                    </p>
                  </div>
                </button>
              )
            })}
          </div>
        </div>
      )}

      <div className="bg-orange-50 border border-orange-100 rounded-2xl p-3 mb-4 text-sm text-orange-700">
        <FiCreditCard className="inline-block align-[-0.125em] mr-1" aria-hidden />After you place the order, we'll WhatsApp you an invoice with a UPI QR code. Your order is confirmed once it's paid.
        {campaign && (
          <p className="mt-1 text-xs text-orange-700">
            <FiHeart className="inline-block align-[-0.125em] mr-1" aria-hidden />Includes ₹{rupees(campaign.costAmount)} contribution to "{campaign.name}"
          </p>
        )}
      </div>

      {error && <div className="bg-red-50 border border-red-200 rounded-xl p-3 mb-4 text-sm text-red-600">{error}</div>}

      {outOfArea && (pinState.status === 'unserviceable' || pinState.status === 'invalid') && (
        <p className="text-xs text-gray-500 text-center mb-2">
          Choose an address in our{' '}
          <button onClick={() => navigate('/delivery-areas')} className="font-semibold text-orange-700 underline">
            delivery area
          </button>{' '}
          to place your order.
        </p>
      )}

      <button
        onClick={placeOrder}
        disabled={placing || outOfArea || items.length === 0}
        className="w-full bg-cocoa hover:bg-cocoa-soft disabled:opacity-60 text-white font-bold py-4 rounded-2xl transition-colors text-base shadow-lg shadow-cocoa/15"
      >
        {placing
          ? 'Placing order…'
          : selections.length > 1
            ? `Place ${selections.length} Orders · ₹${grandTotal.toLocaleString('en-IN')}`
            : `Place Order · ₹${grandTotal.toLocaleString('en-IN')}`}
      </button>
      <p className="text-[11px] text-gray-400 text-center mt-2">
        By continuing you agree to our{' '}
        <Link to="/terms" className="underline">Terms</Link>,{' '}
        <Link to="/refund-policy" className="underline">Refund</Link> and{' '}
        <Link to="/shipping-policy" className="underline">Delivery</Link> policies.
      </p>

    </div>
  )
}

/** "Add ₹15 to feed 1 community dog": quick picks plus a stepper. Counts on the kindness meter once paid. */
function CommunityMealPicker({ price, count, onChange }: { price: number; count: number; onChange: (n: number) => void }) {
  const rupees = toRupees(price)
  const set = (n: number) => onChange(Math.max(0, Math.min(99, n)))
  return (
    <div className="bg-white rounded-3xl ring-1 ring-orange-100 shadow-sm mb-4 overflow-hidden border border-orange-100">
      <div className="px-4 pt-4 pb-3 flex items-start gap-3">
        <img
          src={STREETIE_MEAL_PHOTO_TIGHT}
          alt={STREETIE_MEAL_ALT}
          loading="lazy"
          className="w-16 h-16 rounded-2xl object-cover flex-shrink-0 ring-1 ring-orange-100"
        />
        <div className="flex-1 min-w-0">
          <h3 className="font-bold text-gray-900 text-sm">Feed a community dog</h3>
          <p className="text-xs text-gray-500 mt-0.5">
            ₹{rupees} feeds a streetie a fresh meal. Counts on your kindness meter once paid.
          </p>
          <MealsTicker variant="inline" className="mt-1.5" />
        </div>
      </div>
      <div className="px-4 pb-4 flex items-center gap-2 flex-wrap">
        {[0, 1, 3, 5].map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => set(n)}
            aria-pressed={count === n}
            className={`px-3 py-2 rounded-xl text-xs font-bold border transition-colors ${
              count === n ? 'bg-orange-500 border-orange-500 text-white' : 'border-gray-200 text-gray-700 hover:border-orange-300'
            }`}
          >
            {n === 0 ? 'No, thanks' : `${n} streetie${n === 1 ? '' : 's'} · ₹${n * rupees}`}
          </button>
        ))}
        <div className="flex items-center gap-1 ml-auto" role="group" aria-label="Number of community dogs to feed">
          <button
            type="button"
            onClick={() => set(count - 1)}
            disabled={count === 0}
            className="w-8 h-8 rounded-full border border-gray-200 text-gray-700 font-bold disabled:opacity-40"
            aria-label="One less"
          >
            −
          </button>
          <span className="w-8 text-center text-sm font-black text-gray-900" aria-live="polite">
            {count}
          </span>
          <button
            type="button"
            onClick={() => set(count + 1)}
            className="w-8 h-8 rounded-full bg-orange-500 text-white font-bold"
            aria-label="One more"
          >
            +
          </button>
        </div>
      </div>
      {count > 0 && (
        <p className="px-4 py-2 bg-orange-50 text-xs font-bold text-orange-700">
          <FiHeart className="inline-block align-[-0.125em] mr-1" aria-hidden />You're feeding {count} community dog{count === 1 ? '' : 's'} (₹{count * rupees}). Thank you!
        </p>
      )}
    </div>
  )
}
