import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import PDFDocument from 'pdfkit'
import QRCode from 'qrcode'
import { z } from 'zod'
import { config } from './config.js'
import { one, query, type Queryable } from './db.js'
import { todayIST } from './dates.js'
import { badRequest, notFound } from './http.js'

/**
 * GST invoices for orders. Prices on the site already include GST, so an invoice never changes
 * what the customer pays: it shows the order total and splits the GST out of it (CGST + SGST inside
 * Karnataka, IGST for another state). The admin creates the invoice once the order is placed, sends
 * the PDF link on WhatsApp, and confirms the order when the UPI payment comes in.
 */

// ---- Settings (admin page: Invoice settings) ----

const text = (max: number) => z.string().trim().max(max).default('')
export const invoiceSettingsSchema = z.object({
  businessName: z.string().trim().min(1, 'Enter the business name').max(120),
  legalName: text(160),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => v === '' || /^[0-9]{2}[A-Z0-9]{10}[0-9A-Z]Z[0-9A-Z]$/.test(v), 'A GSTIN has 15 characters, like 29ABCDE1234F1Z5')
    .default(''),
  address: text(400),
  state: text(60),
  phone: text(30),
  email: text(120),
  website: text(120),
  upiId: z
    .string()
    .trim()
    .refine((v) => v === '' || /^[A-Za-z0-9._-]{2,256}@[A-Za-z][A-Za-z0-9.-]{1,63}$/.test(v), 'A UPI ID looks like name@okhdfcbank')
    .default(''),
  upiName: text(80),
  logoUrl: text(1000),
  gstRate: z.number().min(0, 'GST rate can’t be negative').max(28, 'GST rate is at most 28%').default(5),
  hsnCode: text(12),
  prefix: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{1,8}$/, 'Prefix: up to 8 letters, numbers or dashes')
    .default('NNT'),
  accentColor: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Colour like #F28C28')
    .default('#F28C28'),
  notes: text(600),
  terms: text(1200),
  signatory: text(80),
  /** Shown on the website's Contact page (needed for payment gateway approval). */
  grievanceOfficer: text(80),
  supportHours: text(120),
})
export type InvoiceSettings = z.infer<typeof invoiceSettingsSchema>

const DEFAULTS: InvoiceSettings = invoiceSettingsSchema.parse({ businessName: 'Nom Nom Tails Care Collective' })

export async function invoiceSettings(db?: Queryable): Promise<InvoiceSettings> {
  const row = await one("SELECT value FROM settings WHERE key = 'invoice'", [], db)
  return { ...DEFAULTS, ...(row?.value ?? {}) }
}

/**
 * Public business details for the website's About, Contact and policy pages. Comes from Invoice
 * settings, falling back to the SEO business profile, so the pages always match the invoices.
 */
export async function publicBusinessDetails(db?: Queryable) {
  const [s, seoRow] = await Promise.all([invoiceSettings(db), one("SELECT value FROM settings WHERE key = 'seo'", [], db)])
  const b = (seoRow?.value?.business ?? {}) as Record<string, unknown>
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
  const seoAddress = [str(b.street), str(b.locality), str(b.city), str(b.region), str(b.postalCode)].filter(Boolean).join(', ')
  return {
    businessName: s.businessName,
    legalName: s.legalName,
    gstin: s.gstin,
    address: s.address || seoAddress,
    state: s.state || str(b.region),
    phone: s.phone || str(b.phone) || '+91 99168 69595',
    email: s.email || str(b.email),
    website: s.website,
    grievanceOfficer: s.grievanceOfficer,
    supportHours: s.supportHours,
  }
}

// ---- Invoice data ----

export interface InvoiceLine {
  name: string
  hsn: string
  quantity: number
  /** Price of one, GST included (paise). */
  rate: number
  amount: number
}

export interface InvoiceData {
  number: string
  date: string
  orderId: string
  deliveryDate: string
  /** Meals sponsored for streeties, with no food: no delivery date is printed. */
  sponsorship?: boolean
  /** A meal plan's invoice: orderId is the plan's id, and the plan's dates are printed instead of a delivery date. */
  plan?: { startDate: string; endDate: string }
  seller: Pick<InvoiceSettings, 'businessName' | 'legalName' | 'gstin' | 'address' | 'state' | 'phone' | 'email' | 'website'>
  buyer: { name: string; phone: string; email: string; address: string; state: string }
  lines: InvoiceLine[]
  /** Discounts and credit, as negative amounts. */
  adjustments: { label: string; amount: number }[]
  total: number
  /** GST is shown only when the business has a GSTIN. */
  gst: null | { rate: number; taxable: number; cgst: number; sgst: number; igst: number; intraState: boolean }
  upi: { id: string; name: string }
  notes: string
  terms: string
  signatory: string
  accentColor: string
  logoUrl: string
}

/** Financial year (April to March) of a YYYY-MM-DD date, like 2026-27. */
export function financialYear(date: string) {
  const [y, m] = date.split('-').map(Number)
  const start = m >= 4 ? y : y - 1
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`
}

/** Splits GST out of a GST-inclusive amount. */
export function splitGst(total: number, rate: number, intraState: boolean) {
  const taxable = Math.round((total * 100) / (100 + rate))
  const tax = total - taxable
  const cgst = intraState ? Math.floor(tax / 2) : 0
  return { rate, taxable, cgst, sgst: intraState ? tax - cgst : 0, igst: intraState ? 0 : tax, intraState }
}

const sameState = (a: string, b: string) => !a || !b || a.trim().toLowerCase() === b.trim().toLowerCase()

/** What the invoice for this order shows, from the order as it is now and the current settings. */
async function buildData(orderId: string, number: string, date: string, db?: Queryable): Promise<InvoiceData> {
  const o = await one(
    `SELECT o.*, u.name AS user_name, u.email AS user_email, u.phone AS user_phone FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = $1`,
    [orderId],
    db,
  )
  if (!o) throw notFound('Order not found')
  const s = await invoiceSettings(db)
  const items = await query('SELECT name, price, quantity, portion IS NOT NULL AS sized FROM order_items WHERE order_id = $1 ORDER BY id', [orderId], db)
  const gifts = await query(
    `SELECT c.name, cc.amount FROM campaign_contributions cc JOIN campaigns c ON c.id = cc.campaign_id WHERE cc.order_id = $1 AND cc.status <> 'FAILED'`,
    [orderId],
    db,
  )
  const hsn = s.hsnCode
  const lines: InvoiceLine[] = items.map((i) => ({ name: i.name, hsn, quantity: i.quantity, rate: i.price, amount: i.price * i.quantity }))
  if (o.delivery_fee > 0) {
    // Customers only see prices with delivery included, so it goes into the dish it came with (its trial day, a single line).
    const single = lines.filter((l, i) => items[i].sized && l.quantity === 1).sort((a, b) => b.amount - a.amount)[0]
    if (single) {
      single.rate += o.delivery_fee
      single.amount += o.delivery_fee
    } else lines.push({ name: 'Delivery', hsn, quantity: 1, rate: o.delivery_fee, amount: o.delivery_fee })
  }
  if (o.community_meals > 0) {
    lines.push({ name: o.kind === 'SPONSORSHIP' ? 'Sponsored meal for streeties' : 'Feed a community dog (meal)', hsn, quantity: o.community_meals, rate: o.community_meal_price, amount: o.community_meals * o.community_meal_price })
  }
  for (const g of gifts) lines.push({ name: `Kindness: ${g.name}`, hsn, quantity: 1, rate: g.amount, amount: g.amount })
  const adjustments: { label: string; amount: number }[] = []
  if (o.discount_amount > 0) adjustments.push({ label: o.discount_label || (o.coupon_code ? `Coupon ${o.coupon_code}` : 'Discount'), amount: -o.discount_amount })
  if (o.credit_used > 0) adjustments.push({ label: 'Referral credit', amount: -o.credit_used })
  // Anything else that changed the total (an old order, a manual fix) shows as its own line, so it always adds up.
  const sum = lines.reduce((n, l) => n + l.amount, 0) + adjustments.reduce((n, a) => n + a.amount, 0)
  if (sum !== o.total_amount) adjustments.push({ label: 'Adjustment', amount: o.total_amount - sum })

  const a = o.address ?? {}
  const buyerState = a.state ?? ''
  return {
    number,
    date,
    orderId: o.id,
    sponsorship: o.kind === 'SPONSORSHIP',
    deliveryDate: typeof o.delivery_date === 'string' ? o.delivery_date : todayIST(new Date(o.delivery_date).getTime()),
    seller: {
      businessName: s.businessName,
      legalName: s.legalName,
      gstin: s.gstin,
      address: s.address,
      state: s.state,
      phone: s.phone,
      email: s.email,
      website: s.website,
    },
    buyer: {
      name: a.fullName || o.user_name,
      phone: a.phone || o.user_phone || '',
      email: o.user_email,
      address: [a.line1, a.line2, a.city, a.state, a.pin].filter(Boolean).join(', '),
      state: buyerState,
    },
    lines,
    adjustments,
    total: o.total_amount,
    gst: s.gstin ? splitGst(o.total_amount, s.gstRate, sameState(s.state, buyerState)) : null,
    upi: { id: s.upiId, name: s.upiName || s.businessName },
    notes: s.notes,
    terms: s.terms,
    signatory: s.signatory,
    accentColor: s.accentColor,
    logoUrl: s.logoUrl,
  }
}

/** The next invoice number, PREFIX/2026-27/0001 within each financial year. Call inside a transaction. */
async function nextNumber(db: Queryable) {
  const date = todayIST()
  const fy = financialYear(date)
  const { prefix } = await invoiceSettings(db)
  // One numbering at a time, so two invoices made at once can't take the same number.
  await query('SELECT pg_advisory_xact_lock(727275)', [], db)
  const seq = ((await one('SELECT MAX(seq) AS n FROM invoices WHERE fy = $1', [fy], db))?.n ?? 0) + 1
  return { date, fy, seq, number: `${prefix}/${fy}/${String(seq).padStart(4, '0')}` }
}

/**
 * Creates the order's invoice, or refreshes it (same number) so it matches the order and settings
 * as they are now. Numbers run PREFIX/2026-27/0001 within each financial year.
 */
export async function issueInvoice(orderId: string, db: Queryable) {
  const order = await one('SELECT id, status FROM orders WHERE id = $1 FOR UPDATE', [orderId], db)
  if (!order) throw notFound('Order not found')
  if (order.status === 'CANCELLED') throw badRequest('This order was cancelled, so it has no invoice.')
  const existing = await one('SELECT * FROM invoices WHERE order_id = $1', [orderId], db)
  if (existing) {
    const data = await buildData(orderId, existing.number, existing.data.date, db)
    return one('UPDATE invoices SET data = $2, updated_at = now() WHERE id = $1 RETURNING *', [existing.id, data], db)
  }
  const n = await nextNumber(db)
  const data = await buildData(orderId, n.number, n.date, db)
  return one(
    'INSERT INTO invoices (order_id, number, fy, seq, token, data) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
    [orderId, n.number, n.fy, n.seq, randomBytes(18).toString('base64url'), data],
    db,
  )
}

const shortDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })

/** What a meal plan's invoice shows: the plan as one line, at the price the customer booked it for. */
async function buildPlanData(subscriptionId: string, number: string, date: string, db?: Queryable): Promise<InvoiceData> {
  const s = await one(
    `SELECT s.*, COALESCE(s.plan_name, m.name, 'Meal plan') AS name, u.name AS user_name, u.email AS user_email, u.phone AS user_phone
       FROM subscriptions s JOIN users u ON u.id = s.user_id LEFT JOIN meal_plans m ON m.id = s.meal_plan_id WHERE s.id = $1`,
    [subscriptionId],
    db,
  )
  if (!s) throw notFound('Meal plan not found')
  const settings = await invoiceSettings(db)
  // Plans are delivered to the customer's latest saved address.
  const a = (await one('SELECT * FROM addresses WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 1', [s.user_id], db)) ?? {}
  const day = (d: unknown) => (typeof d === 'string' ? d : todayIST(new Date(d as string).getTime()))
  const startDate = day(s.start_date)
  const endDate = day(s.end_date)
  const buyerState = a.state ?? ''
  return {
    number,
    date,
    orderId: s.id,
    deliveryDate: startDate,
    plan: { startDate, endDate },
    seller: {
      businessName: settings.businessName,
      legalName: settings.legalName,
      gstin: settings.gstin,
      address: settings.address,
      state: settings.state,
      phone: settings.phone,
      email: settings.email,
      website: settings.website,
    },
    buyer: {
      name: a.full_name || s.user_name,
      phone: a.phone || s.user_phone || '',
      email: s.user_email,
      address: [a.line1, a.line2, a.city, a.state, a.pin].filter(Boolean).join(', '),
      state: buyerState,
    },
    lines: [{ name: `${s.name} (${shortDate(startDate)} to ${shortDate(endDate)})`, hsn: settings.hsnCode, quantity: 1, rate: s.price, amount: s.price }],
    adjustments: [],
    total: s.price,
    gst: settings.gstin ? splitGst(s.price, settings.gstRate, sameState(settings.state, buyerState)) : null,
    upi: { id: settings.upiId, name: settings.upiName || settings.businessName },
    notes: settings.notes,
    terms: settings.terms,
    signatory: settings.signatory,
    accentColor: settings.accentColor,
    logoUrl: settings.logoUrl,
  }
}

/** Creates a meal plan's invoice, or refreshes it with the same number. Same numbering as orders. */
export async function issuePlanInvoice(subscriptionId: string, db: Queryable) {
  const sub = await one('SELECT id, status FROM subscriptions WHERE id = $1 FOR UPDATE', [subscriptionId], db)
  if (!sub) throw notFound('Meal plan not found')
  if (sub.status === 'CANCELLED') throw badRequest('This plan was cancelled, so it has no invoice.')
  const existing = await one('SELECT * FROM invoices WHERE subscription_id = $1', [subscriptionId], db)
  if (existing) {
    const data = await buildPlanData(subscriptionId, existing.number, existing.data.date, db)
    return one('UPDATE invoices SET data = $2, updated_at = now() WHERE id = $1 RETURNING *', [existing.id, data], db)
  }
  const n = await nextNumber(db)
  const data = await buildPlanData(subscriptionId, n.number, n.date, db)
  return one(
    'INSERT INTO invoices (subscription_id, number, fy, seq, token, data) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
    [subscriptionId, n.number, n.fy, n.seq, randomBytes(18).toString('base64url'), data],
    db,
  )
}

/** A made-up invoice with the current settings, for previewing the layout. */
export async function sampleInvoice(): Promise<InvoiceData> {
  const s = await invoiceSettings()
  const lines: InvoiceLine[] = [
    { name: 'Chicken & Rice Bowl', hsn: s.hsnCode, quantity: 2, rate: 18000, amount: 36000 },
    { name: 'Delivery', hsn: s.hsnCode, quantity: 1, rate: 1000, amount: 1000 },
    { name: 'Feed a community dog (meal)', hsn: s.hsnCode, quantity: 3, rate: 1500, amount: 4500 },
  ]
  const adjustments = [{ label: 'Coupon WELCOME50', amount: -5000 }]
  const total = 36500
  return {
    number: `${s.prefix}/${financialYear(todayIST())}/0001`,
    date: todayIST(),
    orderId: 'sample-order-1a2b3c',
    deliveryDate: todayIST(),
    seller: { businessName: s.businessName, legalName: s.legalName, gstin: s.gstin, address: s.address, state: s.state, phone: s.phone, email: s.email, website: s.website },
    buyer: { name: 'Asha Rao', phone: '9876543210', email: 'asha@example.com', address: '12, 4th Cross, Sahakar Nagar, Bengaluru, Karnataka, 560092', state: 'Karnataka' },
    lines,
    adjustments,
    total,
    gst: s.gstin ? splitGst(total, s.gstRate, true) : null,
    upi: { id: s.upiId, name: s.upiName || s.businessName },
    notes: s.notes,
    terms: s.terms,
    signatory: s.signatory,
    accentColor: s.accentColor,
    logoUrl: s.logoUrl,
  }
}

// ---- WhatsApp ----

/** UPI payment link for the amount still due. Opens GPay, PhonePe, Paytm… and is what the QR code holds. */
export function upiLink(upi: { id: string; name: string }, amount: number, note: string) {
  const p = new URLSearchParams({ pa: upi.id, pn: upi.name, am: (amount / 100).toFixed(2), cu: 'INR', tn: note.slice(0, 50) })
  return `upi://pay?${p.toString().replace(/\+/g, '%20')}`
}

const rupeesText = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`

/** The message the admin sends on WhatsApp with the invoice link. */
export function whatsappText(data: InvoiceData, url: string, due: number, customerFirstName: string) {
  const lines = [
    data.sponsorship
      ? `Hi ${customerFirstName}, thank you for sponsoring meals for streeties with ${data.seller.businessName}! 🐾`
      : data.plan
        ? `Hi ${customerFirstName}, thank you for booking a meal plan with ${data.seller.businessName}! 🐾`
        : `Hi ${customerFirstName}, thank you for your order with ${data.seller.businessName}! 🐾`,
    ``,
    `Invoice ${data.number} for ${rupeesText(data.total)}: ${url}`,
  ]
  if (due > 0 && data.upi.id) {
    lines.push(``, `Please pay ${rupeesText(due)} by UPI to ${data.upi.id} (or scan the QR code in the invoice).`)
  }
  if (data.sponsorship) lines.push(due > 0 ? `Once it's paid, the meals go to our feeders across North Bengaluru.` : `It's paid. Thank you for feeding streeties!`)
  else if (data.plan) lines.push(due > 0 ? `We'll confirm your plan as soon as the payment comes in.` : `It's paid. Thank you!`)
  else lines.push(due > 0 ? `We'll confirm your order as soon as the payment comes in.` : `It's paid. Thank you!`)
  return lines.join('\n')
}

// ---- Amount in words (Indian numbering) ----

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']

function below1000(n: number): string {
  const h = Math.floor(n / 100)
  const r = n % 100
  const rest = r < 20 ? ONES[r] : `${TENS[Math.floor(r / 10)]}${r % 10 ? ' ' + ONES[r % 10] : ''}`
  return [h ? `${ONES[h]} Hundred` : '', rest].filter(Boolean).join(' ')
}

function wholeWords(n: number): string {
  if (n === 0) return 'Zero'
  const parts: string[] = []
  const crore = Math.floor(n / 10000000)
  const lakh = Math.floor((n % 10000000) / 100000)
  const thousand = Math.floor((n % 100000) / 1000)
  const rest = n % 1000
  if (crore) parts.push(`${wholeWords(crore)} Crore`)
  if (lakh) parts.push(`${below1000(lakh)} Lakh`)
  if (thousand) parts.push(`${below1000(thousand)} Thousand`)
  if (rest) parts.push(below1000(rest))
  return parts.join(' ')
}

export function amountInWords(paise: number) {
  const rupees = Math.floor(paise / 100)
  const p = paise % 100
  return `Rupees ${wholeWords(rupees)}${p ? ` and ${wholeWords(p)} Paise` : ''} Only`
}

// ---- PDF ----

const here = path.dirname(fileURLToPath(import.meta.url))
// assets/ sits at the package root; this file runs from src/ (dev) or dist/src/ (build).
export const assetsDir = [path.resolve(here, '../assets'), path.resolve(here, '../../assets')].find((d) => existsSync(d)) ?? 'assets'

/** The logo as PNG/JPG bytes: the uploaded one if it is a PNG or JPG on this server, else the brand icon. */
export function logoBytes(logoUrl: string): Buffer | null {
  const stored = logoUrl.startsWith(config.publicUrl) ? logoUrl.slice(config.publicUrl.length) : logoUrl
  const candidates: string[] = []
  if (stored.startsWith('/storage/') && /\.(png|jpe?g)$/i.test(stored)) {
    const file = path.resolve(config.uploadDir, stored.slice('/storage/'.length))
    if (file.startsWith(path.resolve(config.uploadDir))) candidates.push(file)
  }
  candidates.push(path.join(assetsDir, 'logo-default.png'))
  for (const f of candidates) {
    try {
      return readFileSync(f)
    } catch {
      /* next */
    }
  }
  return null
}

const money = (paise: number) => {
  const sign = paise < 0 ? '−' : ''
  return `${sign}₹${(Math.abs(paise) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}
const longDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

/** Mixes the accent colour with white, for table header and band backgrounds. */
function tint(hex: string, amount: number) {
  const n = parseInt(hex.slice(1), 16)
  const mix = (c: number) => Math.round(c + (255 - c) * amount)
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => mix(c).toString(16).padStart(2, '0')).join('')}`
}

/**
 * Draws the invoice as an A4 PDF. paid is the amount received so far, read live when the PDF is
 * opened: once the order is paid in full the QR code makes way for a PAID mark.
 */
export async function renderInvoicePdf(data: InvoiceData, paid: number): Promise<Buffer> {
  const due = Math.max(0, data.total - paid)
  const qr = due > 0 && data.upi.id ? await QRCode.toBuffer(upiLink(data.upi, due, `Invoice ${data.number}`), { margin: 1, width: 360, errorCorrectionLevel: 'M' }) : null

  const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: `Invoice ${data.number}`, Author: data.seller.businessName } })
  const chunks: Buffer[] = []
  doc.on('data', (c: Buffer) => chunks.push(c))
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))))

  doc.registerFont('regular', path.join(assetsDir, 'fonts/Inter-Regular.otf'))
  doc.registerFont('bold', path.join(assetsDir, 'fonts/Inter-Bold.otf'))
  const accent = data.accentColor || '#F28C28'
  const ink = '#2B211C'
  const muted = '#7A6A60'
  const line = '#E8DED6'
  const left = 40
  const right = doc.page.width - 40
  const width = right - left

  // Header: logo and business on the left, invoice details on the right.
  const top = 40
  const logo = logoBytes(data.logoUrl)
  let textLeft = left
  if (logo) {
    try {
      doc.image(logo, left, top, { fit: [64, 64] })
      textLeft = left + 76
    } catch {
      /* unreadable image: leave it out */
    }
  }
  doc.font('bold').fontSize(15).fillColor(ink).text(data.seller.businessName, textLeft, top, { width: 270 })
  doc.font('regular').fontSize(8.5).fillColor(muted)
  const sellerLines = [
    data.seller.legalName,
    data.seller.address,
    [data.seller.phone && `Phone ${data.seller.phone}`, data.seller.email].filter(Boolean).join(' · '),
    data.seller.website,
    data.seller.gstin && `GSTIN ${data.seller.gstin}`,
  ].filter(Boolean) as string[]
  for (const l of sellerLines) doc.text(l, textLeft, undefined, { width: 270 })
  const headerBottom = Math.max(doc.y, top + 64)

  doc.font('bold').fontSize(18).fillColor(accent).text(data.gst ? 'TAX INVOICE' : 'INVOICE', right - 200, top, { width: 200, align: 'right' })
  const meta: [string, string][] = [
    ['Invoice no.', data.number],
    ['Invoice date', longDate(data.date)],
    [data.plan ? 'Meal plan' : 'Order', `#${data.orderId.slice(-6).toUpperCase()}`],
    ...(data.plan
      ? ([['Plan starts', longDate(data.plan.startDate)], ['Plan ends', longDate(data.plan.endDate)]] as [string, string][])
      : data.sponsorship
        ? []
        : ([['Delivery date', longDate(data.deliveryDate)]] as [string, string][])),
  ]
  let my = top + 28
  for (const [k, v] of meta) {
    doc.font('regular').fontSize(8.5).fillColor(muted).text(k, right - 200, my, { width: 90 })
    doc.font('bold').fillColor(ink).text(v, right - 110, my, { width: 110, align: 'right' })
    my += 13
  }

  // Bill to, and payment status.
  let y = Math.max(headerBottom, my) + 16
  doc.moveTo(left, y).lineTo(right, y).lineWidth(0.8).strokeColor(line).stroke()
  y += 12
  doc.font('bold').fontSize(8).fillColor(muted).text('BILL TO', left, y)
  doc.font('bold').fontSize(10.5).fillColor(ink).text(data.buyer.name, left, y + 12, { width: 300 })
  doc.font('regular').fontSize(8.5).fillColor(muted)
  for (const l of [data.buyer.address, [data.buyer.phone, data.buyer.email].filter(Boolean).join(' · ')].filter(Boolean)) {
    doc.text(l, left, undefined, { width: 300 })
  }
  if (data.gst && data.buyer.state) doc.text(`Place of supply: ${data.buyer.state}`, left, undefined, { width: 300 })
  const billBottom = doc.y

  const badgeW = 150
  const badgeX = right - badgeW
  if (due === 0) {
    doc.roundedRect(badgeX, y, badgeW, 44, 8).fill('#E5F5EA')
    doc.font('bold').fontSize(16).fillColor('#1E7B3C').text('PAID', badgeX, y + 8, { width: badgeW, align: 'center' })
    doc.font('regular').fontSize(8).text('Thank you!', badgeX, y + 28, { width: badgeW, align: 'center' })
  } else {
    doc.roundedRect(badgeX, y, badgeW, 44, 8).fill(tint(accent, 0.85))
    doc.font('regular').fontSize(8).fillColor(muted).text('AMOUNT DUE', badgeX, y + 8, { width: badgeW, align: 'center' })
    doc.font('bold').fontSize(15).fillColor(ink).text(money(due), badgeX, y + 20, { width: badgeW, align: 'center' })
  }
  y = Math.max(billBottom, y + 44) + 18

  // Items table.
  const cols = data.gst
    ? [
        { key: 'name', label: 'Item', x: left + 8, w: 225, align: 'left' as const },
        { key: 'hsn', label: 'HSN/SAC', x: left + 238, w: 60, align: 'left' as const },
        { key: 'qty', label: 'Qty', x: left + 300, w: 40, align: 'right' as const },
        { key: 'rate', label: 'Rate', x: left + 345, w: 75, align: 'right' as const },
        { key: 'amount', label: 'Amount', x: left + 425, w: width - 433, align: 'right' as const },
      ]
    : [
        { key: 'name', label: 'Item', x: left + 8, w: 290, align: 'left' as const },
        { key: 'qty', label: 'Qty', x: left + 300, w: 40, align: 'right' as const },
        { key: 'rate', label: 'Rate', x: left + 345, w: 75, align: 'right' as const },
        { key: 'amount', label: 'Amount', x: left + 425, w: width - 433, align: 'right' as const },
      ]
  doc.rect(left, y, width, 22).fill(tint(accent, 0.82))
  doc.font('bold').fontSize(8.5).fillColor(ink)
  for (const c of cols) doc.text(c.label, c.x, y + 7, { width: c.w, align: c.align })
  y += 22
  const ensureRoom = (h: number) => {
    if (y + h > doc.page.height - 60) {
      doc.addPage()
      y = 40
    }
  }
  doc.font('regular').fontSize(9)
  for (const l of data.lines) {
    const h = Math.max(20, doc.heightOfString(l.name, { width: cols[0].w }) + 10)
    ensureRoom(h)
    const cells: Record<string, string> = { name: l.name, hsn: l.hsn || '-', qty: String(l.quantity), rate: money(l.rate), amount: money(l.amount) }
    doc.fillColor(ink)
    for (const c of cols) doc.text(cells[c.key], c.x, y + 6, { width: c.w, align: c.align })
    y += h
    doc.moveTo(left, y).lineTo(right, y).lineWidth(0.5).strokeColor(line).stroke()
  }

  // Totals.
  y += 8
  const labelX = right - 260
  const row = (label: string, value: string, opts: { bold?: boolean; color?: string; size?: number } = {}) => {
    ensureRoom(18)
    doc.font(opts.bold ? 'bold' : 'regular').fontSize(opts.size ?? 9).fillColor(opts.color ?? ink)
    doc.text(label, labelX, y, { width: 160 })
    doc.text(value, right - 100, y, { width: 92, align: 'right' })
    y += (opts.size ?? 9) + 7
  }
  const itemsTotal = data.lines.reduce((n, l) => n + l.amount, 0)
  if (data.adjustments.length) {
    row('Subtotal', money(itemsTotal))
    for (const a of data.adjustments) row(a.label, money(a.amount), { color: '#1E7B3C' })
  }
  ensureRoom(30)
  doc.rect(labelX - 8, y - 3, right - labelX + 8, 24).fill(tint(accent, 0.9))
  y += 3
  row(data.gst ? 'Total (incl. GST)' : 'Total', money(data.total), { bold: true, size: 11 })
  y += 4
  if (data.gst) {
    const g = data.gst
    row('Taxable value', money(g.taxable), { color: muted })
    if (g.intraState) {
      row(`CGST @ ${g.rate / 2}%`, money(g.cgst), { color: muted })
      row(`SGST @ ${g.rate / 2}%`, money(g.sgst), { color: muted })
    } else {
      row(`IGST @ ${g.rate}%`, money(g.igst), { color: muted })
    }
  }
  if (paid > 0 && due > 0) {
    row('Paid so far', money(-paid), { color: '#1E7B3C' })
    row('Balance due', money(due), { bold: true })
  }
  ensureRoom(30)
  doc.font('regular').fontSize(8.5).fillColor(muted).text(`Amount in words: ${amountInWords(data.total)}`, left, y + 4, { width })
  y = doc.y + 16

  // Pay by UPI.
  if (qr) {
    ensureRoom(140)
    doc.roundedRect(left, y, width, 128, 10).lineWidth(1).strokeColor(tint(accent, 0.6)).stroke()
    doc.image(qr, left + 12, y + 10, { width: 108 })
    const tx = left + 136
    doc.font('bold').fontSize(12).fillColor(ink).text(`Pay ${money(due)} by UPI`, tx, y + 16, { width: width - 150 })
    doc.font('regular').fontSize(9).fillColor(muted)
    doc.text('Scan the QR code with any UPI app (Google Pay, PhonePe, Paytm, BHIM).', tx, y + 36, { width: width - 150 })
    doc.font('bold').fillColor(ink).text(`UPI ID: ${data.upi.id}`, tx, y + 62, { width: width - 150 })
    doc.font('regular').fillColor(muted).text(`Name: ${data.upi.name}`, tx, y + 76, { width: width - 150 })
    doc.text(`Please add "${data.number}" in the payment note. We confirm your ${data.plan ? 'plan' : 'order'} once the payment comes in.`, tx, y + 92, { width: width - 150 })
    y += 142
  }

  // Notes, terms and signature.
  const block = (title: string, body: string) => {
    if (!body) return
    ensureRoom(40)
    doc.font('bold').fontSize(8).fillColor(muted).text(title.toUpperCase(), left, y)
    doc.font('regular').fontSize(8.5).fillColor(ink).text(body, left, doc.y + 2, { width: width - 180 })
    y = doc.y + 10
  }
  const notesTop = y
  block('Notes', data.notes)
  block('Terms', data.terms)
  if (data.signatory) {
    const sy = Math.max(notesTop + 10, y - 30)
    doc.font('bold').fontSize(9).fillColor(ink).text(`For ${data.seller.businessName}`, right - 170, sy, { width: 170, align: 'right' })
    doc.font('regular').fontSize(8.5).fillColor(muted).text(data.signatory, right - 170, sy + 30, { width: 170, align: 'right' })
    y = Math.max(y, sy + 46)
  }

  doc.page.margins.bottom = 0 // so the footer line doesn't start a new page
  doc.font('regular').fontSize(7.5).fillColor(muted).text('This is a computer-generated invoice and needs no signature.', left, doc.page.height - 50, {
    width,
    align: 'center',
    lineBreak: false,
  })
  doc.end()
  return done
}
