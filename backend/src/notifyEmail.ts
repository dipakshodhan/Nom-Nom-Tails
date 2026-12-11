import { siteUrl } from './accountTokens.js'
import { query } from './db.js'
import { emailEnabled, sendMail, type Mail } from './mailer.js'

/**
 * Order emails. Every committed in-app notification row is the source, so an email goes only for
 * something that really happened (a rolled-back order never emails), and each row is claimed
 * before sending, so it emails at most once.
 *   ORDERS_MAIL_FROM  sender for customer order emails, e.g. "Nom Nom Tails Orders <orders@nomnomtails.in>"
 *                     (falls back to MAIL_FROM). Replies go to the same address.
 *   ORDERS_MAIL_TO    the shop inbox told about new orders, plans, sponsorships, online payments and
 *                     customer cancellations. Unset = no shop emails.
 */

/** Customer notifications that are order updates (not referral credit, offers etc.). */
const CUSTOMER_PREFIXES = ['ORDER_', 'SUBSCRIPTION_', 'SPONSORSHIP_', 'PAYMENT_']
export const isCustomerOrderEmail = (type: string) => CUSTOMER_PREFIXES.some((p) => type.startsWith(p))

/** Shop emails: things the customer did (or paid online), never the team's own changes. */
const SHOP_TYPES = new Set([
  'ORDER_PLACED',
  'SUBSCRIPTION_CREATED',
  'SPONSORSHIP_PLACED',
  'ORDER_PAID_ONLINE',
  'SUBSCRIPTION_PAID_ONLINE',
  'ORDER_CANCELLED',
  'SPONSORSHIP_CANCELLED',
  'SUBSCRIPTION_CANCELLED',
])

const ordersFrom = () => process.env.ORDERS_MAIL_FROM || process.env.MAIL_FROM || process.env.SMTP_USER || undefined
const replyAddress = (from?: string) => (from ? (/<([^>]+)>/.exec(from)?.[1] ?? from) : undefined)
const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

function layout(o: { heading: string; greeting?: string; lines: string[]; button: string; url: string; footer: string }) {
  return `<div style="background:#fbf3e8;padding:24px 12px;font-family:Arial,sans-serif;color:#3b2a20">
<div style="max-width:480px;margin:auto;background:#fff;border-radius:16px;padding:24px">
<p style="margin:0 0 4px;font-size:13px;font-weight:bold;color:#ea7a1f">🐾 Nom Nom Tails</p>
<h1 style="margin:0 0 16px;font-size:20px;line-height:1.3">${esc(o.heading)}</h1>
${o.greeting ? `<p>${esc(o.greeting)}</p>` : ''}${o.lines.map((l) => `<p style="line-height:1.5">${esc(l)}</p>`).join('')}
<p style="margin:24px 0"><a href="${esc(o.url)}" style="background:#ea7a1f;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:bold">${esc(o.button)}</a></p>
<p style="font-size:13px;color:#7a6a60;line-height:1.5">${esc(o.footer)}</p>
</div></div>`
}

/** The email a customer gets for one order update. */
export function customerOrderEmail(n: { type: string; title: string; body: string; name: string; email: string }): Mail {
  const plan = n.type.startsWith('SUBSCRIPTION_')
  const url = `${siteUrl()}${plan ? '/subscriptions' : '/orders'}`
  const button = plan ? 'See my meal plans' : 'See my orders'
  const greeting = `Hi ${n.name.split(' ')[0] || 'there'},`
  const footer = 'Questions? Just reply to this email, or WhatsApp us on 99168 69595.'
  const from = ordersFrom()
  return {
    to: n.email,
    from,
    replyTo: replyAddress(from),
    subject: `${n.title} · Nom Nom Tails`,
    text: `${greeting}\n\n${n.body}\n\n${button}: ${url}\n\n${footer}\n\nNom Nom Tails`,
    html: layout({ heading: n.title, greeting, lines: [n.body], button, url, footer }),
  }
}

/** The email the shop inbox gets for a new order, plan, sponsorship, online payment or cancellation. */
export function shopOrderEmail(n: { title: string; body: string; customer?: { name: string; email: string; phone: string | null } | null }, to: string): Mail {
  const who = n.customer ? [`Customer: ${n.customer.name}`, n.customer.phone ? `Phone: ${n.customer.phone}` : '', `Email: ${n.customer.email}`].filter(Boolean) : []
  const url = `${(process.env.PUBLIC_URL || 'https://api.nomnomtails.in').replace(/\/$/, '')}/admin/`
  const footer = 'Sent by the Nom Nom Tails website. Reply to email the customer.'
  return {
    to,
    replyTo: n.customer?.email,
    subject: n.title,
    text: `${n.title}\n\n${n.body}\n\n${who.join('\n')}\n\nOpen admin: ${url}`,
    html: layout({ heading: n.title, lines: [n.body, ...who], button: 'Open admin', url, footer }),
  }
}

let running = false

/**
 * At most this many order emails per customer a day. A real customer gets a handful; this stops anyone
 * using a made-up account (with someone else's email) to send lots of mail from our address.
 */
export const CUSTOMER_EMAILS_PER_DAY = 20
const perCustomer = new Map<string, { count: number; reset: number }>()
function underDailyCap(userId: string) {
  const now = Date.now()
  const e = perCustomer.get(userId)
  if (!e || e.reset < now) {
    for (const [k, v] of perCustomer) if (v.reset < now) perCustomer.delete(k)
    perCustomer.set(userId, { count: 1, reset: now + 86_400_000 })
    return true
  }
  e.count++
  return e.count <= CUSTOMER_EMAILS_PER_DAY
}

/** Sends emails for notification rows not yet handled. Safe to call often. */
export async function sendPendingOrderEmails() {
  if (running || !emailEnabled()) return
  running = true
  try {
    const mine = await query(
      `UPDATE notifications n SET emailed_at = now()
         FROM users u
        WHERE n.id IN (SELECT id FROM notifications WHERE emailed_at IS NULL ORDER BY created_at LIMIT 50 FOR UPDATE SKIP LOCKED)
          AND u.id = n.user_id
       RETURNING n.type, n.title, n.body, n.created_at, u.id AS user_id, u.name, u.email, u.is_active`,
    )
    for (const r of mine) {
      if (!r.is_active || !r.email || !isCustomerOrderEmail(r.type) || Date.now() - new Date(r.created_at).getTime() > 86_400_000) continue
      if (!underDailyCap(r.user_id)) continue
      await sendMail(customerOrderEmail(r))
    }
    const shopTo = process.env.ORDERS_MAIL_TO
    const shop = await query(
      `UPDATE admin_notifications a SET emailed_at = now()
        WHERE a.id IN (SELECT id FROM admin_notifications WHERE emailed_at IS NULL ORDER BY created_at LIMIT 50 FOR UPDATE SKIP LOCKED)
       RETURNING a.type, a.title, a.body, a.created_at, a.customer_id, a.actor_id,
                 (SELECT role FROM users WHERE id = a.actor_id) AS actor_role`,
    )
    if (!shopTo) return
    for (const r of shop) {
      if (!SHOP_TYPES.has(r.type) || (r.actor_id && r.actor_role !== 'CUSTOMER') || Date.now() - new Date(r.created_at).getTime() > 86_400_000) continue
      const c = r.customer_id ? (await query('SELECT name, email, phone FROM users WHERE id = $1', [r.customer_id]))[0] : null
      await sendMail(shopOrderEmail({ title: r.title, body: r.body, customer: c }, shopTo))
    }
  } catch (err) {
    console.error('order emails failed', (err as Error).message)
  } finally {
    running = false
  }
}

/** Checks for new order emails every 20 seconds while the API runs. */
export function startOrderEmails() {
  const timer = setInterval(() => void sendPendingOrderEmails(), 20_000)
  timer.unref()
}
