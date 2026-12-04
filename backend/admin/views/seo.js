// SEO & sharing: site-wide titles and descriptions, the business details Google shows, search
// console codes, a check of every dish, and each dish's own SEO fields (opened from Dishes).
import { $, api, esc, fieldHtml, icon, openForm, pageHead, refresh, save, toast, view } from '../lib.js'

const TITLE_MAX = 60
const DESC_MIN = 70
const DESC_MAX = 160

// ---- Shared helpers (same rules as the API, so the previews match what Google gets) ----

const flat = (v) => String(v ?? '').replace(/[••]/g, ' ').replace(/\s+/g, ' ').trim()
export function summary(v, max = DESC_MAX) {
  const s = flat(v)
  if (s.length <= max) return s
  const cut = s.slice(0, max - 1)
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 30)).replace(/[\s,.;:–-]+$/, '')}…`
}
export function fullTitle(title, s) {
  const t = String(title || '').trim()
  if (!t) return s.siteName
  return t.toLowerCase().includes(s.siteName.toLowerCase()) ? t : `${t} ${s.titleSeparator} ${s.siteName}`
}
export const slugify = (name) =>
  String(name || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').slice(0, 70).replace(/^-+|-+$/g, '') || 'dish'
const defaultImage = (s) => s.defaultImage || `${s.siteUrl}/og-image.jpg`
const host = (url) => String(url).replace(/^https?:\/\//, '').replace(/\/$/, '')

/** What a dish shows in Google and link previews, from its fields (with the same fallbacks as the API). */
function dishMeta(p, seo, slug, s) {
  const photos = p.images?.length ? p.images : p.imageUrl ? [{ url: p.imageUrl, alt: '' }] : []
  return {
    title: fullTitle(seo.metaTitle || p.name, s),
    description: seo.metaDescription || summary(p.description) || s.defaultDescription,
    url: `${s.siteUrl}/dish/${slug || p.slug || p.id}`,
    image: seo.shareImage || photos[0]?.url || defaultImage(s),
    noindex: !!seo.noindex,
  }
}

/** Google result + WhatsApp-style link card for one page. */
function previewHtml(m, s) {
  const tLen = m.title.length
  const dLen = m.description.length
  const count = (n, ok, label) => `<span class="seo-count ${ok ? 'ok' : 'warn'}">${n} ${label}</span>`
  return `<div class="seo-previews">
    <div class="seo-preview-box">
      <p class="seo-preview-label">${icon('search')} Google</p>
      ${m.noindex ? '<p class="seo-hidden">Hidden from Google</p>' : ''}
      <div class="serp ${m.noindex ? 'dim' : ''}">
        <div class="serp-site"><img src="${esc(s.siteUrl)}/favicon-48.png" alt=""><span><b>${esc(s.siteName)}</b><small>${esc(host(m.url))}</small></span></div>
        <div class="serp-title">${esc(m.title.length > 64 ? `${m.title.slice(0, 63)}…` : m.title)}</div>
        <div class="serp-desc">${esc(m.description.length > 165 ? `${m.description.slice(0, 164)}…` : m.description)}</div>
      </div>
      <p class="seo-counts">${count(tLen, tLen <= TITLE_MAX, `/ ${TITLE_MAX} title`)} ${count(dLen, dLen >= DESC_MIN && dLen <= DESC_MAX, `description (best ${DESC_MIN}–${DESC_MAX})`)}</p>
    </div>
    <div class="seo-preview-box">
      <p class="seo-preview-label">${icon('share')} WhatsApp, Facebook, X</p>
      <div class="share-card">
        <img src="${esc(m.image)}" alt="" onerror="this.style.visibility='hidden'">
        <div><b>${esc(m.title)}</b><span>${esc(m.description)}</span><small>${esc(host(s.siteUrl))}</small></div>
      </div>
    </div>
  </div>`
}

// ---- One dish ----

/** Dish SEO dialog: web address, title, description, keywords, share photo, hide from Google. */
export async function editDishSeo(p) {
  const s = await api('/admin/seo-settings')
  const seo = p.seo || {}
  const photos = p.images?.length ? p.images : p.imageUrl ? [{ url: p.imageUrl, alt: '' }] : []
  const fields = [
    { type: 'html', html: '<div id="seo-preview"></div>' },
    { type: 'section', label: 'Web address' },
    {
      name: 'slug', label: `${host(s.siteUrl)}/dish/…`, value: p.slug || '', maxlength: 80, placeholder: slugify(p.name),
      help: 'Small letters, numbers and dashes. Changing it breaks links already shared, so set it once. Empty = made from the name.',
    },
    { type: 'section', label: 'Google and link previews' },
    { name: 'metaTitle', label: 'Page title', value: seo.metaTitle, maxlength: 120, placeholder: p.name, help: `Empty = the dish name. "${s.titleSeparator} ${s.siteName}" is added after it.` },
    {
      name: 'metaDescription', label: 'Description', type: 'textarea', maxlength: 320, rows: 3, value: seo.metaDescription,
      placeholder: summary(p.description) || 'One or two sentences: what it is, who it is for, why it is good.',
      help: 'Shown under the title in Google and in link previews. Empty = the start of the dish description.',
    },
    { name: 'keywords', label: 'Keywords, comma separated', value: seo.keywords, maxlength: 300, placeholder: s.keywords, help: 'Words people search for, like "fresh dog food Yelahanka". Empty = the site keywords.' },
    { type: 'section', label: 'Share photo' },
    {
      type: 'html',
      html: photos.length
        ? `<div class="share-pick">${photos.map((ph, i) => `<button type="button" class="share-pick-item" data-url="${esc(ph.url)}" data-alt="${esc(ph.alt || '')}"><img src="${esc(ph.url)}" alt=""><span>${i === 0 ? 'Main photo' : `Photo ${i + 1}`}</span></button>`).join('')}</div>`
        : '',
    },
    { name: 'shareImage', label: 'Share photo link', type: 'image', value: seo.shareImage },
    { name: 'shareImageAlt', label: 'What the share photo shows', value: seo.shareImageAlt, maxlength: 300, placeholder: photos[0]?.alt || p.name },
    { type: 'note', label: 'Empty = the main photo. Wide photos (1200 × 630) look best in WhatsApp and Facebook.' },
    { name: 'noindex', label: 'Hide this dish from Google (it still opens by link)', type: 'checkbox', value: seo.noindex },
  ]
  const pending = openForm(`${p.name}: SEO & sharing`, fields)
  const form = $('#dialog-form')
  $('#dialog').classList.add('wide')
  const read = () => ({
    slug: form.querySelector('[name="slug"]').value.trim(),
    metaTitle: form.querySelector('[name="metaTitle"]').value,
    metaDescription: form.querySelector('[name="metaDescription"]').value,
    shareImage: form.querySelector('[name="shareImage"]').value.trim(),
    noindex: form.querySelector('[name="noindex"]').checked,
  })
  const render = () => {
    const v = read()
    $('#seo-preview', form).innerHTML = previewHtml(dishMeta(p, v, v.slug || slugify(p.name), s), s)
    form.querySelectorAll('.share-pick-item').forEach((b) => b.classList.toggle('on', (v.shareImage || photos[0]?.url) === b.dataset.url))
  }
  form.addEventListener('input', render)
  form.addEventListener('change', render)
  form.querySelectorAll('.share-pick-item').forEach((b) => (b.onclick = () => {
    const first = b.dataset.url === photos[0]?.url
    form.querySelector('[name="shareImage"]').value = first ? '' : b.dataset.url
    if (!first && !form.querySelector('[name="shareImageAlt"]').value) form.querySelector('[name="shareImageAlt"]').value = b.dataset.alt
    render()
  }))
  render()
  const v = await pending
  $('#dialog').classList.remove('wide')
  if (!v) return
  const { slug, ...rest } = v
  save(() => api(`/admin/products/${p.id}`, { method: 'PATCH', body: { slug: slug.trim().toLowerCase(), seo: { ...rest, shareImage: rest.shareImage.trim() } } }), 'SEO saved')
}

// ---- Site-wide settings page ----

const TYPES = [
  ['PetStore', 'Pet store'],
  ['LocalBusiness', 'Local business'],
  ['FoodEstablishment', 'Food business'],
  ['Store', 'Shop'],
]
const PAGES = [
  ['home', 'Home page'],
  ['premium', 'Meal plans page'],
  ['kindness', 'Kindness page'],
  ['sponsor', 'Sponsor meals page'],
  ['deliveryAreas', 'Delivery areas page'],
]

const FIELDS = (s) => [
  { section: 'Website' },
  { name: 'siteUrl', label: 'Website address', value: s.siteUrl, help: 'Used in Google, the sitemap and every shared link.' },
  { name: 'siteName', label: 'Site name', value: s.siteName, maxlength: 80 },
  { name: 'titleSeparator', label: 'Between page title and site name', type: 'select', value: s.titleSeparator, options: ['|', '-', '·', '–'].map((x) => ({ value: x, label: `Fresh dog food ${x} ${s.siteName}` })) },
  { name: 'defaultDescription', label: 'Default description', type: 'textarea', maxlength: 320, rows: 3, value: s.defaultDescription, help: 'Used where a page or dish has none of its own.' },
  { name: 'keywords', label: 'Keywords, comma separated', value: s.keywords, maxlength: 500 },
  { name: 'defaultImage', label: 'Default share picture', type: 'image', value: s.defaultImage },
  { type: 'note', label: 'Shown when the home page or a page without its own photo is shared. 1200 × 630 works best. Empty = the built-in Nom Nom Tails picture.' },
  { name: 'defaultImageAlt', label: 'What the share picture shows', value: s.defaultImageAlt, maxlength: 300 },
  { name: 'twitterHandle', label: 'X (Twitter) account', value: s.twitterHandle, placeholder: '@nomnomtails' },
  { section: 'Page titles and descriptions' },
  ...PAGES.flatMap(([k, label]) => [
    { name: `pages.${k}.title`, label: `${label}: title`, value: s.pages[k].title, maxlength: 120 },
    { name: `pages.${k}.description`, label: `${label}: description`, type: 'textarea', maxlength: 320, rows: 2, value: s.pages[k].description, placeholder: s.defaultDescription },
  ]),
  { section: 'Your business on Google' },
  { type: 'note', label: 'Google uses these for local searches like "dog food near me". Leave out anything you don’t want public.' },
  { name: 'business.type', label: 'Kind of business', type: 'select', value: s.business.type, options: TYPES.map(([value, label]) => ({ value, label })) },
  { name: 'business.name', label: 'Business name', value: s.business.name, maxlength: 120 },
  { name: 'business.phone', label: 'Phone', value: s.business.phone, inputmode: 'tel' },
  { name: 'business.email', label: 'Email', value: s.business.email, type: 'email' },
  { name: 'business.street', label: 'Street address (kitchen)', value: s.business.street, maxlength: 200 },
  { name: 'business.locality', label: 'Area', value: s.business.locality, placeholder: 'Yelahanka' },
  { name: 'business.city', label: 'City', value: s.business.city },
  { name: 'business.region', label: 'State', value: s.business.region },
  { name: 'business.postalCode', label: 'Pincode', value: s.business.postalCode, inputmode: 'numeric', maxlength: 6 },
  { name: 'business.latitude', label: 'Latitude', value: s.business.latitude ?? '', inputmode: 'decimal', placeholder: '13.1007' },
  { name: 'business.longitude', label: 'Longitude', value: s.business.longitude ?? '', inputmode: 'decimal', placeholder: '77.5963', help: 'In Google Maps, long-press your kitchen and copy the two numbers.' },
  { name: 'business.areaServed', label: 'Areas you deliver to, comma separated', type: 'textarea', maxlength: 800, rows: 2, value: s.business.areaServed, placeholder: 'Empty = the areas switched on under Delivery areas' },
  { name: 'business.openingHours', label: 'Opening hours', value: s.business.openingHours, help: 'Like Mo-Su 07:00-20:00, or Mo-Fr 08:00-18:00, Sa 09:00-14:00' },
  { name: 'business.priceRange', label: 'Price range', value: s.business.priceRange, maxlength: 10 },
  { name: 'business.sameAs', label: 'Your Instagram, Facebook, Google Maps links, one per line', type: 'textarea', maxlength: 5000, rows: 3, value: (s.business.sameAs || []).join('\n') },
  { section: 'Search Console' },
  { name: 'googleVerification', label: 'Google verification code', value: s.googleVerification, help: 'Google Search Console > Add property > URL prefix > HTML tag. Paste the whole tag or just the code.' },
  { name: 'bingVerification', label: 'Bing verification code', value: s.bingVerification },
]

/** Accepts a pasted <meta name="google-site-verification" content="..."> tag or just the code. */
const verificationCode = (v) => /content=["']([^"']+)["']/i.exec(v)?.[1] ?? v.trim()

function readSettings(form, fields) {
  const out = { pages: {}, business: {} }
  for (const f of fields) {
    if (!f.name) continue
    const el = form.querySelector(`[name="${f.name}"]`)
    let v = el.value
    if (f.name === 'business.sameAs') v = v.split(/\s+/).map((x) => x.trim()).filter(Boolean)
    if (f.name === 'business.latitude' || f.name === 'business.longitude') v = v.trim() === '' ? null : Number(v)
    if (f.name.endsWith('Verification')) v = verificationCode(v)
    const parts = f.name.split('.')
    let o = out
    while (parts.length > 1) {
      const k = parts.shift()
      o = o[k] ??= {}
    }
    o[parts[0]] = v
  }
  return out
}

/** Problems worth fixing on a dish, in plain words. */
function dishIssues(p, s) {
  const seo = p.seo || {}
  const m = dishMeta(p, seo, p.slug, s)
  const issues = []
  if (!p.slug) issues.push('No web address yet')
  if (m.title.length > TITLE_MAX) issues.push(`Title is long (${m.title.length}), Google cuts it`)
  if (!seo.metaDescription) issues.push(flat(p.description).length < DESC_MIN ? 'Description too short' : 'Uses the start of the description')
  else if (seo.metaDescription.length > DESC_MAX) issues.push(`Description is long (${seo.metaDescription.length})`)
  const photos = p.images?.length ? p.images : p.imageUrl ? [{ url: p.imageUrl, alt: '' }] : []
  if (!photos.length) issues.push('No photo for link previews')
  const noAlt = photos.filter((ph) => !ph.alt).length
  if (noAlt) issues.push(`${noAlt} photo${noAlt > 1 ? 's' : ''} without a description`)
  return issues
}

export async function seo() {
  const [s, products] = await Promise.all([api('/admin/seo-settings'), api('/admin/products')])
  const fields = FIELDS(s)
  const live = products.filter((p) => p.isActive)
  const enc = encodeURIComponent
  const tools = [
    ['Sitemap (send this to Google)', `${s.siteUrl}/sitemap.xml`],
    ['Google Search Console', 'https://search.google.com/search-console'],
    ['Test the home page with Google', `https://search.google.com/test/rich-results?url=${enc(`${s.siteUrl}/`)}`],
    ['Check a Facebook / WhatsApp preview', `https://developers.facebook.com/tools/debug/?q=${enc(`${s.siteUrl}/`)}`],
  ]
  view().innerHTML = `${pageHead('SEO & sharing', 'How Nom Nom Tails shows up in Google and in links people share on WhatsApp, Facebook and X.')}
    <div class="seo-layout">
      <form id="seo-form" class="card settings-form">
        <div id="seo-home-preview"></div>
        ${fields.map((f) => (f.section ? `<h2 class="form-section">${esc(f.section)}</h2>` : fieldHtml(f))).join('')}
        <p class="error" id="seo-error"></p>
        <div class="actions"><button type="submit">Save settings</button></div>
      </form>
      <div class="seo-side">
        <div class="card">
          <h2 class="card-title">Dishes</h2>
          <p class="muted">Each dish has its own page, title, description and share photo. Fix the ones marked below.</p>
          <div class="seo-dishes">
            ${live.map((p) => {
              const issues = dishIssues(p, s)
              return `<div class="seo-dish">
                ${p.imageUrl ? `<img src="${esc(p.imageUrl)}" alt="">` : '<span class="seo-dish-ph"></span>'}
                <div><b>${esc(p.name)}</b>
                  <a class="muted seo-dish-url" href="${esc(s.siteUrl)}/dish/${esc(p.slug || p.id)}" target="_blank" rel="noopener">/dish/${esc(p.slug || p.id)}</a>
                  ${p.seo?.noindex ? '<span class="pill off">Hidden from Google</span>' : ''}
                  ${issues.length ? `<ul class="seo-issues">${issues.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>` : `<p class="seo-good">${icon('check')} Looks good</p>`}
                </div>
                <button class="small ghost" data-seo="${esc(p.id)}">Edit</button>
              </div>`
            }).join('') || '<p class="muted">No dishes on the website yet.</p>'}
          </div>
        </div>
        <div class="card">
          <h2 class="card-title">Tools</h2>
          <ul class="seo-tools">${tools.map(([label, url]) => `<li><a href="${esc(url)}" target="_blank" rel="noopener">${esc(label)} ${icon('external')}</a></li>`).join('')}</ul>
          <p class="muted">Facebook and WhatsApp remember a preview for a while. After changing a photo or title, paste the link into the Facebook tool and press “Scrape again”.</p>
        </div>
      </div>
    </div>`
  const form = $('#seo-form')
  const renderHome = () => {
    const v = readSettings(form, fields)
    const merged = { ...s, ...v, pages: { ...s.pages, ...v.pages }, business: { ...s.business, ...v.business } }
    $('#seo-home-preview').innerHTML = `<h2 class="form-section">Home page preview</h2>${previewHtml(
      { title: fullTitle(merged.pages.home.title, merged), description: merged.pages.home.description || merged.defaultDescription, url: `${merged.siteUrl}/`, image: defaultImage(merged) },
      merged,
    )}`
  }
  form.addEventListener('input', renderHome)
  renderHome()
  form.querySelectorAll('input[type=file][data-target]').forEach((input) => input.addEventListener('change', async () => {
    const fd = new FormData()
    fd.append('file', input.files[0])
    try {
      form.querySelector(`[name="${input.dataset.target}"]`).value = (await api('/admin/uploads', { method: 'POST', form: fd })).url
      toast('Picture uploaded. Save to use it.')
      renderHome()
    } catch (err) { toast(err.message) }
  }))
  form.onsubmit = async (e) => {
    e.preventDefault()
    $('#seo-error').textContent = ''
    try {
      await api('/admin/seo-settings', { method: 'PUT', body: readSettings(form, fields) })
      toast('SEO settings saved')
      refresh()
    } catch (err) {
      $('#seo-error').textContent = err.message
    }
  }
  view().querySelectorAll('[data-seo]').forEach((b) => (b.onclick = () => editDishSeo(products.find((p) => p.id === b.dataset.seo))))
}
