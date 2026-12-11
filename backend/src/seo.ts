import { z } from 'zod'
import { one, query, type Queryable } from './db.js'
import { imageUrl, productImages } from './serializers.js'

/**
 * Search and sharing. The website is a single-page app on static hosting, and WhatsApp, Facebook
 * and X don't run JavaScript when they build a link preview. So the website's index.php asks this
 * module (GET /api/seo/page?path=...) for the tags of the page being opened and writes them into
 * the HTML before it is sent: title, description, canonical link, Open Graph and X cards, and
 * schema.org data (the business on the home page, the dish with its price on a dish page). The app
 * asks for the same tags as people move between pages. Text comes from the owner's settings
 * ('seo', the SEO & sharing page in admin) and each dish's SEO fields, with sensible fallbacks.
 */

// ---- Settings ----

const text = (max: number, fallback = '') => z.string().trim().max(max).default(fallback)
const page = (title: string, description: string) =>
  z.object({ title: text(120, title), description: text(320, description) }).prefault({})
const optionalNumber = (min: number, max: number) =>
  z.preprocess((v) => (v === '' || v === undefined ? null : typeof v === 'string' ? Number(v) : v), z.number().min(min).max(max).nullable()).default(null)

export const BUSINESS_TYPES = ['PetStore', 'LocalBusiness', 'FoodEstablishment', 'Store'] as const

export const seoSettingsSchema = z.object({
  /** The website's address, used for canonical links, the sitemap and share links. */
  siteUrl: z
    .string()
    .trim()
    .regex(/^https?:\/\/[^/\s]+\/?$/i, 'The website address looks like https://nomnomtails.in (no path)')
    .default('https://nomnomtails.in')
    .transform((v) => v.replace(/\/+$/, '')),
  siteName: z.string().trim().min(1, 'Enter the site name').max(80).default('Nom Nom Tails'),
  /** Between the page title and the site name: "EasyBase | Nom Nom Tails". */
  titleSeparator: z.enum(['|', '-', '·', '–']).default('|'),
  defaultDescription: text(
    320,
    'Fresh, home-cooked dog food made every morning and delivered to your door in North Bengaluru. Try a day, then subscribe. 5% helps feed streeties.',
  ),
  /** Picture shown when a page without its own photo is shared (1200 × 630 works best). Empty = the built-in one. */
  defaultImage: text(1000),
  defaultImageAlt: text(300, 'Nom Nom Tails: fresh home-cooked dog food delivered in Bengaluru'),
  keywords: text(500, 'fresh dog food Bengaluru, home cooked dog food Bangalore, dog food delivery North Bengaluru, dog meal subscription, healthy dog food, community dogs Bengaluru'),
  /** X (Twitter) account, like @nomnomtails. */
  twitterHandle: z
    .string()
    .trim()
    .refine((v) => v === '' || /^@?[A-Za-z0-9_]{1,15}$/.test(v), 'An X handle looks like @nomnomtails')
    .default('')
    .transform((v) => (v && !v.startsWith('@') ? `@${v}` : v)),
  pages: z
    .object({
      home: page('Fresh home-cooked dog food, North Bengaluru', ''),
      premium: page('Fresh dog food plans: weekly and monthly', 'Daily fresh dog food portioned to your furbaby\'s weight. Weekly or monthly plans across North Bengaluru. Pause or skip any time.'),
      kindness: page('Feed community dogs and streeties in Bengaluru', '5% of every Nom Nom Tails order helps feed community dogs. Add a fresh meal for a streetie to any order.'),
      sponsor: page('Sponsor meals for streeties in Bengaluru', 'Feed a streetie for ₹15. Your meals go to 100+ volunteer feeders across North Bengaluru. Pick how many, pay, done.'),
      deliveryAreas: page('Dog food delivery areas in North Bengaluru', 'Check if Nom Nom Tails delivers fresh, home-cooked dog food to your pincode in North Bengaluru.'),
    })
    .prefault({}),
  /** The business as Google shows it (schema.org LocalBusiness on the home page). */
  business: z
    .object({
      type: z.enum(BUSINESS_TYPES).default('PetStore'),
      name: text(120, 'Nom Nom Tails Care Collective'),
      phone: text(30, '+91 99168 69595'),
      email: text(120),
      street: text(200),
      locality: text(120),
      city: text(80, 'Bengaluru'),
      region: text(80, 'Karnataka'),
      postalCode: z
        .string()
        .trim()
        .refine((v) => v === '' || /^[1-9][0-9]{5}$/.test(v), 'A pincode has 6 digits')
        .default(''),
      latitude: optionalNumber(-90, 90),
      longitude: optionalNumber(-180, 180),
      /** Comma separated. Empty = the areas switched on under Delivery areas. */
      areaServed: text(800),
      /** Like "Mo-Su 07:00-20:00"; several separated by commas. */
      openingHours: text(200, 'Mo-Su 07:00-20:00'),
      priceRange: text(10, '₹₹'),
      /** Instagram, Facebook, Google Maps and other profile links. */
      sameAs: z.array(z.string().trim().url('Each profile link must be a full https:// link').max(500)).max(10).default([]),
    })
    .prefault({}),
  googleVerification: text(120),
  bingVerification: text(120),
})
export type SeoSettings = z.output<typeof seoSettingsSchema>

export async function seoSettings(db?: Queryable): Promise<SeoSettings> {
  const row = await one("SELECT value FROM settings WHERE key = 'seo'", [], db)
  const parsed = seoSettingsSchema.safeParse(row?.value ?? {})
  return parsed.success ? parsed.data : seoSettingsSchema.parse({})
}

// ---- Per dish ----

export const productSeoSchema = z
  .object({
    metaTitle: text(120),
    metaDescription: text(320),
    keywords: text(300),
    /** Picture for link previews; empty = the dish's first photo. */
    shareImage: text(1000),
    shareImageAlt: text(300),
    /** Keep this dish out of Google and the sitemap (it still opens by link). */
    noindex: z.boolean().default(false),
  })
  .strict()
export type ProductSeo = z.output<typeof productSeoSchema>

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(80, 'Keep the web address under 80 characters')
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use small letters, numbers and dashes, like chicken-rice-bowl')

export function slugify(name: string) {
  const s = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 70)
    .replace(/^-+|-+$/g, '')
  return s || 'dish'
}

/** A free web address for a dish, from its name: "chicken-bowl", then "chicken-bowl-2"... */
export async function uniqueSlug(name: string, exceptId: string | null = null, db?: Queryable) {
  const base = slugify(name)
  const taken = new Set(
    (await query('SELECT slug FROM products WHERE slug LIKE $1 AND ($2::text IS NULL OR id <> $2)', [`${base}%`, exceptId], db)).map((r) => r.slug),
  )
  if (!taken.has(base)) return base
  for (let n = 2; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`
}

export function readProductSeo(v: unknown): ProductSeo {
  const parsed = productSeoSchema.safeParse(v ?? {})
  return parsed.success ? parsed.data : productSeoSchema.parse({})
}

// ---- Page tags ----

export interface PageMeta {
  /** HTTP status for the page: 404 for a dish that isn't on the menu or an unknown address. */
  status: number
  title: string
  description: string
  /** Full canonical address; null on pages kept out of search. */
  canonical: string | null
  url: string
  image: string
  imageAlt: string
  keywords: string
  robots: string
  type: 'website' | 'product'
  price?: { amount: string; currency: 'INR' }
  jsonLd: object[]
}

/** About, contact, pricing and policy pages: fixed titles, linked in the site footer. */
export const POLICY_PAGES: Record<string, [string, string]> = {
  '/about': ['About us', 'Nom Nom Tails Care Collective cooks fresh, home-style dog food in Bengaluru and helps feed community dogs.'],
  '/contact': ['Contact us', 'Call, WhatsApp or email Nom Nom Tails for orders, meal plans and support in Bengaluru.'],
  '/pricing': ['Pricing', 'Prices for Nom Nom Tails fresh dog food meals and plans. All prices in ₹, GST and delivery included.'],
  '/terms': ['Terms and conditions', 'The terms for ordering fresh dog food and meal plans from Nom Nom Tails.'],
  '/privacy': ['Privacy policy', 'What details Nom Nom Tails collects, why, and how we keep them safe.'],
  '/refund-policy': ['Cancellation and refund policy', 'How to cancel, skip or pause Nom Nom Tails orders and plans, and how refunds work.'],
  '/shipping-policy': ['Shipping and delivery policy', 'Where and when Nom Nom Tails delivers fresh dog food in Bengaluru.'],
  '/policies': ['Policies and help', 'All Nom Nom Tails policies: terms, privacy, refunds, delivery and contact.'],
}

const PRIVATE: [RegExp, string][] = [
  [/^\/cart$/, 'Your cart'],
  [/^\/checkout$/, 'Checkout'],
  [/^\/login$/, 'Log in'],
  [/^\/signup$/, 'Sign up'],
  [/^\/forgot-password$/, 'Forgot password'],
  [/^\/reset-password$/, 'Set a new password'],
  [/^\/verify-email$/, 'Confirm your email'],
  [/^\/orders$/, 'Your orders'],
  [/^\/profile(\/.*)?$/, 'Your profile'],
  [/^\/pets(\/.*)?$/, 'Your pets'],
  [/^\/subscriptions$/, 'Your meal plans'],
  [/^\/notifications$/, 'Notifications'],
  [/^\/subscribe-dish$/, 'Subscribe'],
  [/^\/subscription-checkout$/, 'Subscribe'],
]

/** Plain text for a meta description: one line, cut at a word near `max` characters. */
export function summary(value: string, max = 160) {
  const flat = String(value ?? '')
    .replace(/[••]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (flat.length <= max) return flat
  const cut = flat.slice(0, max - 1)
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 30)).replace(/[\s,.;:–-]+$/, '')}…`
}

export function fullTitle(title: string, s: SeoSettings) {
  const t = title.trim()
  if (!t) return s.siteName
  return t.toLowerCase().includes(s.siteName.toLowerCase()) ? t : `${t} ${s.titleSeparator} ${s.siteName}`
}

const rupees = (paise: number) => (paise / 100).toFixed(2)
/** The price customers see: a dish priced by dog weight shows its cheapest day with delivery included. */
/** From-price per day incl. delivery (a weekly delivery's charge spread over its 7 days), whole rupees. */
const shownPrice = (r: any) =>
  r.sizing?.sizes?.length
    ? Math.round((r.price + (Number(r.sizing.deliveryFeePerDay) || 0) / (r.sizing.weeklyDelivery ? 7 : 1)) / 100) * 100
    : r.price
/** Drops empty values so the structured data stays tidy. */
function clean<T>(v: T): T {
  if (Array.isArray(v)) return v.map(clean).filter((x) => x != null && x !== '' && !(Array.isArray(x) && !x.length)) as T
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, x] of Object.entries(v)) {
      const c = clean(x)
      if (c == null || c === '' || (Array.isArray(c) && !c.length) || (typeof c === 'object' && !Array.isArray(c) && Object.keys(c).length === 0)) continue
      out[k] = c
    }
    return out as T
  }
  return v
}

export function defaultImage(s: SeoSettings) {
  return imageUrl(s.defaultImage) ?? `${s.siteUrl}/og-image.jpg`
}

async function areasServed(s: SeoSettings, db?: Queryable) {
  const typed = s.business.areaServed.split(',').map((a) => a.trim()).filter(Boolean)
  if (typed.length) return typed
  const rows = await query('SELECT DISTINCT area_name FROM serviceable_pincodes WHERE is_active ORDER BY area_name LIMIT 60', [], db).catch(() => [])
  return rows.map((r) => r.area_name as string)
}

/** Our Instagram is always one of the business profiles, even if the admin list leaves it out. */
export const INSTAGRAM_URL = 'https://www.instagram.com/nomnomtails/'
export function withInstagram(links: string[]) {
  const has = links.some((l) => /instagram\.com\/nomnomtails\/?(\?.*)?$/i.test(l))
  return has ? links : [...links, INSTAGRAM_URL]
}

export async function businessJsonLd(s: SeoSettings, db?: Queryable) {
  const b = s.business
  const areas = await areasServed(s, db)
  return clean({
    '@context': 'https://schema.org',
    '@type': b.type,
    '@id': `${s.siteUrl}/#business`,
    name: b.name || s.siteName,
    alternateName: b.name && b.name !== s.siteName ? s.siteName : '',
    url: `${s.siteUrl}/`,
    logo: `${s.siteUrl}/icon-512.png`,
    image: defaultImage(s),
    description: s.pages.home.description || s.defaultDescription,
    telephone: b.phone,
    email: b.email,
    priceRange: b.priceRange,
    address: {
      '@type': 'PostalAddress',
      streetAddress: b.street,
      addressLocality: b.locality || b.city,
      addressRegion: b.region,
      postalCode: b.postalCode,
      addressCountry: 'IN',
    },
    geo: b.latitude != null && b.longitude != null ? { '@type': 'GeoCoordinates', latitude: b.latitude, longitude: b.longitude } : null,
    areaServed: areas.map((name) => ({ '@type': 'Place', name: name.includes(b.city) ? name : `${name}, ${b.city}` })),
    openingHours: b.openingHours.split(',').map((h) => h.trim()).filter(Boolean),
    sameAs: withInstagram(b.sameAs),
  })
}

function productJsonLd(r: any, url: string, images: string[], s: SeoSettings) {
  const sized = r.sizing && Array.isArray(r.sizing.sizes) && r.sizing.sizes.length > 0
  const availability = 'https://schema.org/InStock'
  return clean({
    '@context': 'https://schema.org',
    '@type': 'Product',
    '@id': `${url}#product`,
    name: r.name,
    description: summary(r.description, 5000),
    image: images,
    sku: r.id,
    url,
    category: 'Pet food',
    brand: { '@type': 'Brand', name: s.siteName },
    offers: sized
      ? { '@type': 'AggregateOffer', priceCurrency: 'INR', lowPrice: rupees(shownPrice(r)), offerCount: r.sizing.sizes.length, availability, url }
      : {
          '@type': 'Offer',
          priceCurrency: 'INR',
          price: rupees(r.price),
          availability,
          itemCondition: 'https://schema.org/NewCondition',
          url,
          seller: { '@type': 'Organization', name: s.business.name || s.siteName },
        },
  })
}

function breadcrumbs(items: [string, string][]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item })),
  }
}

/** Normalises a requested path: no query, no trailing slash, decoded safely. */
export function cleanPath(raw: unknown) {
  let p = typeof raw === 'string' ? raw : '/'
  p = p.split(/[?#]/)[0] || '/'
  if (!p.startsWith('/')) p = `/${p}`
  try {
    p = decodeURIComponent(p)
  } catch {
    /* keep as is */
  }
  p = p.replace(/\/{2,}/g, '/')
  if (p.length > 1) p = p.replace(/\/+$/, '')
  return p.slice(0, 300)
}

/** The tags for one page of the website. */
export async function pageMeta(rawPath: unknown, db?: Queryable): Promise<PageMeta> {
  const s = await seoSettings(db)
  const path = cleanPath(rawPath)
  const base: PageMeta = {
    status: 200,
    title: fullTitle(s.pages.home.title, s),
    description: s.pages.home.description || s.defaultDescription,
    canonical: `${s.siteUrl}${path === '/' ? '/' : path}`,
    url: `${s.siteUrl}${path === '/' ? '/' : path}`,
    image: defaultImage(s),
    imageAlt: s.defaultImageAlt,
    keywords: s.keywords,
    robots: 'index, follow, max-image-preview:large',
    type: 'website',
    jsonLd: [],
  }
  const hidden = (title: string, status = 200): PageMeta => ({
    ...base,
    status,
    title: fullTitle(title, s),
    canonical: null,
    robots: 'noindex, follow',
    description: s.defaultDescription,
  })

  if (path === '/') {
    return {
      ...base,
      jsonLd: [
        await businessJsonLd(s, db),
        {
          '@context': 'https://schema.org',
          '@type': 'WebSite',
          '@id': `${s.siteUrl}/#website`,
          url: `${s.siteUrl}/`,
          name: s.siteName,
          inLanguage: 'en-IN',
          publisher: { '@id': `${s.siteUrl}/#business` },
        },
      ],
    }
  }

  const statics: Record<string, keyof SeoSettings['pages']> = { '/premium': 'premium', '/kindness': 'kindness', '/sponsor': 'sponsor', '/delivery-areas': 'deliveryAreas' }
  if (statics[path]) {
    const pg = s.pages[statics[path]]
    return {
      ...base,
      title: fullTitle(pg.title, s),
      description: pg.description || s.defaultDescription,
      jsonLd: [breadcrumbs([[s.siteName, `${s.siteUrl}/`], [pg.title || s.siteName, base.url]])],
    }
  }

  const policy = POLICY_PAGES[path]
  if (policy) {
    return {
      ...base,
      title: fullTitle(policy[0], s),
      description: policy[1],
      jsonLd: [breadcrumbs([[s.siteName, `${s.siteUrl}/`], [policy[0], base.url]])],
    }
  }

  const dish = /^\/dish\/([^/]+)$/.exec(path)?.[1]
  if (dish) {
    const r = await one('SELECT * FROM products WHERE (slug = lower($1) OR id = $1) AND is_active', [dish], db)
    if (!r) return hidden('This dish is not on the menu', 404)
    const seo = readProductSeo(r.seo)
    const url = `${s.siteUrl}/dish/${encodeURIComponent(r.slug || r.id)}`
    const photos = productImages(r)
    const image = imageUrl(seo.shareImage) ?? photos[0]?.url ?? defaultImage(s)
    const imageAlt = seo.shareImageAlt || (seo.shareImage ? '' : photos[0]?.alt) || r.name
    return {
      ...base,
      title: fullTitle(seo.metaTitle || r.name, s),
      description: seo.metaDescription || summary(r.description) || s.defaultDescription,
      canonical: seo.noindex ? null : url,
      url,
      image,
      imageAlt,
      keywords: seo.keywords || s.keywords,
      robots: seo.noindex ? 'noindex, follow' : base.robots,
      type: 'product',
      price: { amount: rupees(shownPrice(r)), currency: 'INR' },
      jsonLd: [
        productJsonLd(r, url, photos.length ? photos.map((p) => p.url) : [image], s),
        breadcrumbs([[s.siteName, `${s.siteUrl}/`], [r.name, url]]),
      ],
    }
  }

  const priv = PRIVATE.find(([re]) => re.test(path))
  if (priv) return hidden(priv[1])
  return hidden('Page not found', 404)
}

// ---- HTML ----

const attr = (v: string) => v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
/** JSON that is safe inside a <script> tag. */
const scriptJson = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')

/** The <head> tags for a page. Every tag carries data-seo so the app can swap them on navigation. */
export function renderHead(m: PageMeta, s: SeoSettings) {
  const tags: string[] = []
  const meta = (key: 'name' | 'property', k: string, v: string | undefined | null) => {
    if (v) tags.push(`<meta data-seo ${key}="${k}" content="${attr(v)}">`)
  }
  tags.push(`<title data-seo>${attr(m.title)}</title>`)
  meta('name', 'description', m.description)
  meta('name', 'keywords', m.keywords)
  meta('name', 'robots', m.robots)
  if (m.canonical) tags.push(`<link data-seo rel="canonical" href="${attr(m.canonical)}">`)
  meta('property', 'og:site_name', s.siteName)
  meta('property', 'og:locale', 'en_IN')
  meta('property', 'og:type', m.type)
  meta('property', 'og:title', m.title)
  meta('property', 'og:description', m.description)
  meta('property', 'og:url', m.canonical ?? m.url)
  meta('property', 'og:image', m.image)
  meta('property', 'og:image:alt', m.imageAlt)
  if (m.price) {
    meta('property', 'product:price:amount', m.price.amount)
    meta('property', 'product:price:currency', m.price.currency)
  }
  meta('name', 'twitter:card', 'summary_large_image')
  meta('name', 'twitter:site', s.twitterHandle)
  meta('name', 'twitter:title', m.title)
  meta('name', 'twitter:description', m.description)
  meta('name', 'twitter:image', m.image)
  meta('name', 'twitter:image:alt', m.imageAlt)
  meta('name', 'google-site-verification', s.googleVerification)
  meta('name', 'msvalidate.01', s.bingVerification)
  for (const j of m.jsonLd) tags.push(`<script data-seo type="application/ld+json">${scriptJson(j)}</script>`)
  return tags.join('\n    ')
}

// ---- Sitemap ----

const xml = (v: string) => v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!)
const day = (d: unknown) => (d instanceof Date ? d.toISOString().slice(0, 10) : typeof d === 'string' ? d.slice(0, 10) : '')

export async function sitemapXml(db?: Queryable) {
  const s = await seoSettings(db)
  const dishes = await query('SELECT * FROM products WHERE is_active ORDER BY sort_order, created_at', [], db)
  const latest = dishes.reduce((d: string, r) => (day(r.updated_at) > d ? day(r.updated_at) : d), '')
  const entries: { loc: string; lastmod?: string; priority: string; images?: string[] }[] = [
    { loc: `${s.siteUrl}/`, lastmod: latest, priority: '1.0' },
    { loc: `${s.siteUrl}/premium`, priority: '0.8' },
    { loc: `${s.siteUrl}/kindness`, priority: '0.6' },
    { loc: `${s.siteUrl}/sponsor`, priority: '0.6' },
    { loc: `${s.siteUrl}/delivery-areas`, priority: '0.6' },
    ...Object.keys(POLICY_PAGES).map((p) => ({ loc: `${s.siteUrl}${p}`, priority: p === '/pricing' || p === '/about' ? '0.5' : '0.3' })),
  ]
  for (const r of dishes) {
    if (readProductSeo(r.seo).noindex) continue
    entries.push({
      loc: `${s.siteUrl}/dish/${encodeURIComponent(r.slug || r.id)}`,
      lastmod: day(r.updated_at),
      priority: '0.9',
      images: productImages(r).map((i) => i.url),
    })
  }
  const body = entries
    .map(
      (e) =>
        `  <url>\n    <loc>${xml(e.loc)}</loc>\n${e.lastmod ? `    <lastmod>${e.lastmod}</lastmod>\n` : ''}    <priority>${e.priority}</priority>\n` +
        (e.images ?? []).map((u) => `    <image:image><image:loc>${xml(u)}</image:loc></image:image>\n`).join('') +
        '  </url>',
    )
    .join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${body}\n</urlset>\n`
}
