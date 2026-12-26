import path from 'node:path'
import PDFDocument from 'pdfkit'
import { assetsDir, invoiceSettings, logoBytes } from './invoices.js'
import { navUrl, routeUrl } from './maps.js'
import { rupeesText as rupees } from './notify.js'
import type { deliveryRun, kitchenSheet } from './routes/adminOps.js'

/**
 * The kitchen sheet and the delivery run as A4 PDFs, so the admin app can share them (WhatsApp,
 * email) or save them instead of printing. Same data as the screens, laid out as plain tables.
 */

type Kitchen = Awaited<ReturnType<typeof kitchenSheet>>
type Deliveries = Awaited<ReturnType<typeof deliveryRun>>
type Doc = InstanceType<typeof PDFDocument>

const ink = '#2B211C'
const muted = '#7A6A60'
const rule = '#E8DED6'
const LEFT = 36
const BOTTOM_GAP = 46

/** Whole rupees, as everywhere else on the site. */
/** 1234 g → 1.23 kg; under a kilo stays in grams. */
const kg = (g: number) => (g >= 1000 ? `${(g / 1000).toLocaleString('en-IN', { maximumFractionDigits: 2 })} kg` : `${g} g`)
/** Water is measured in millilitres (1234 ml → 1.23 L), everything else by weight. */
const amt = (v: number, unit?: string) =>
  unit === 'ml' ? (v >= 1000 ? `${(v / 1000).toLocaleString('en-IN', { maximumFractionDigits: 2 })} L` : `${v} ml`) : kg(v)
const longDay = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const plural = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`
const STATUS: Record<string, string> = {
  PENDING: 'New', CONFIRMED: 'Confirmed', READY_FOR_DELIVERY: 'Packed', IN_DELIVERY: 'On the way', DELIVERED: 'Delivered',
  SCHEDULED: 'To deliver', MISSED: 'Missed',
}

function tint(hex: string, amount: number) {
  const n = parseInt(hex.slice(1), 16)
  const mix = (c: number) => Math.round(c + (255 - c) * amount)
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => mix(c).toString(16).padStart(2, '0')).join('')}`
}

interface Sheet {
  doc: Doc
  accent: string
  width: number
  /** Starts a new page if fewer than h points are left. */
  room: (h: number) => void
  heading: (text: string, note?: string, link?: { text: string; url: string }) => void
  para: (text: string, opts?: { color?: string; size?: number }) => void
  table: (cols: Col[], rows: Cell[][]) => void
  finish: () => Promise<Buffer>
}
interface Col { label: string; width: number; align?: 'left' | 'right' | 'center' }
/** A cell is text, a tick box to fill in by hand, or text with a bold first line and a muted second line. */
type Cell = string | { box: true } | { main: string; sub?: string; bold?: boolean; link?: { text: string; url: string } }

async function startSheet(title: string, date: string, summary: string): Promise<Sheet> {
  const s = await invoiceSettings()
  const accent = s.accentColor || '#F28C28'
  const doc = new PDFDocument({ size: 'A4', margin: LEFT, bufferPages: true, info: { Title: `${title} · ${date}`, Author: s.businessName } })
  const chunks: Buffer[] = []
  doc.on('data', (c: Buffer) => chunks.push(c))
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))))
  doc.registerFont('regular', path.join(assetsDir, 'fonts/Inter-Regular.otf'))
  doc.registerFont('bold', path.join(assetsDir, 'fonts/Inter-Bold.otf'))
  const right = doc.page.width - LEFT
  const width = right - LEFT
  const bottom = () => doc.page.height - BOTTOM_GAP

  // Header: logo, business name, then the sheet title and day in big type.
  let textLeft = LEFT
  const logo = logoBytes(s.logoUrl)
  if (logo) {
    try {
      doc.image(logo, LEFT, LEFT, { fit: [40, 40] })
      textLeft = LEFT + 50
    } catch {
      /* unreadable image: leave it out */
    }
  }
  doc.font('bold').fontSize(11).fillColor(muted).text(s.businessName, textLeft, LEFT + 2, { width: width - 50 })
  doc.font('bold').fontSize(20).fillColor(ink).text(title, textLeft, LEFT + 16, { width: width - 50 })
  doc.y = Math.max(doc.y, LEFT + 46) + 4
  doc.font('bold').fontSize(12).fillColor(accent).text(longDay(date), LEFT, doc.y, { width })
  doc.font('regular').fontSize(9.5).fillColor(muted).text(summary, LEFT, doc.y + 2, { width })
  doc.moveTo(LEFT, doc.y + 8).lineTo(right, doc.y + 8).lineWidth(1).strokeColor(rule).stroke()
  doc.y += 16

  const room = (h: number) => {
    if (doc.y + h > bottom()) {
      doc.addPage()
      doc.y = LEFT
    }
  }

  const sheet: Sheet = {
    doc,
    accent,
    width,
    room,
    heading(text, note, link) {
      room(60)
      doc.y += 6
      const y = doc.y
      doc.font('bold').fontSize(13).fillColor(ink).text(text, LEFT, y, { width: width * 0.65 })
      const end = doc.y
      if (note) doc.font('regular').fontSize(9).fillColor(muted).text(note, LEFT + width * 0.65, y + 3, { width: width * 0.35, align: 'right' })
      if (link) doc.font('bold').fontSize(9).fillColor(accent).text(link.text, LEFT + width * 0.65, doc.y + 2, { width: width * 0.35, align: 'right', link: link.url, underline: true })
      doc.y = Math.max(doc.y, end, y + 16) + 4
    },
    para(text, opts = {}) {
      doc.font('regular').fontSize(opts.size ?? 8.5).fillColor(opts.color ?? muted)
      room(doc.heightOfString(text, { width }) + 4)
      doc.text(text, LEFT, doc.y, { width })
      doc.y += 6
    },
    table(cols, rows) {
      const total = cols.reduce((n, c) => n + c.width, 0)
      const widths = cols.map((c) => (c.width / total) * width)
      const xs = widths.map((_, i) => LEFT + widths.slice(0, i).reduce((n, w) => n + w, 0))
      const pad = 5
      const header = () => {
        const y = doc.y
        doc.rect(LEFT, y, width, 18).fill(tint(accent, 0.85))
        doc.font('bold').fontSize(8).fillColor(ink)
        cols.forEach((c, i) => doc.text(c.label.toUpperCase(), xs[i] + pad, y + 5, { width: widths[i] - pad * 2, align: c.align ?? 'left', lineBreak: false }))
        doc.y = y + 18
      }
      const cellHeight = (cell: Cell, w: number) => {
        if (typeof cell === 'string') return doc.font('regular').fontSize(9).heightOfString(cell || ' ', { width: w })
        if ('box' in cell) return 10
        let h = doc.font(cell.bold === false ? 'regular' : 'bold').fontSize(9).heightOfString(cell.main || ' ', { width: w })
        if (cell.sub) h += 1 + doc.font('regular').fontSize(8).heightOfString(cell.sub, { width: w })
        if (cell.link) h += 3 + doc.font('bold').fontSize(8.5).heightOfString(cell.link.text, { width: w })
        return h
      }
      room(18 + 24)
      header()
      for (const row of rows) {
        const h = Math.max(...row.map((cell, i) => cellHeight(cell, widths[i] - pad * 2))) + pad * 2
        if (doc.y + h > bottom()) {
          doc.addPage()
          doc.y = LEFT
          header()
        }
        const y = doc.y
        row.forEach((cell, i) => {
          const opts = { width: widths[i] - pad * 2, align: cols[i].align ?? 'left' }
          if (typeof cell !== 'string' && 'box' in cell) {
            doc.rect(xs[i] + (widths[i] - 10) / 2, y + pad + 1, 10, 10).lineWidth(0.8).strokeColor(muted).stroke()
          } else if (typeof cell === 'string') {
            doc.font('regular').fontSize(9).fillColor(ink).text(cell, xs[i] + pad, y + pad, opts)
          } else {
            doc.font(cell.bold === false ? 'regular' : 'bold').fontSize(9).fillColor(ink).text(cell.main, xs[i] + pad, y + pad, opts)
            if (cell.sub) doc.font('regular').fontSize(8).fillColor(muted).text(cell.sub, xs[i] + pad, doc.y + 1, opts)
            if (cell.link) doc.font('bold').fontSize(8.5).fillColor(accent).text(cell.link.text, xs[i] + pad, doc.y + 3, { ...opts, link: cell.link.url, underline: true })
          }
        })
        doc.moveTo(LEFT, y + h).lineTo(LEFT + width, y + h).lineWidth(0.5).strokeColor(rule).stroke()
        doc.y = y + h
      }
      doc.y += 10
    },
    async finish() {
      // Page numbers in the footer, once every page exists.
      const range = doc.bufferedPageRange()
      for (let i = range.start; i < range.start + range.count; i++) {
        doc.switchToPage(i)
        // Writing below the bottom margin would start a new page, so lift the margin for the footer.
        doc.page.margins.bottom = 0
        doc.font('regular').fontSize(7.5).fillColor(muted)
          .text(`${title} · ${longDay(date)} · page ${i + 1} of ${range.count}`, LEFT, doc.page.height - 32, { width, align: 'center', lineBreak: false })
      }
      doc.end()
      return done
    },
  }
  return sheet
}

/** The kitchen sheet: dishes, meal plan deliveries, sized meals, recipes per bag, add-ons and packing list. */
export async function renderKitchenPdf(k: Kitchen): Promise<Buffer> {
  const s = await startSheet(
    'Kitchen sheet',
    k.date,
    `${plural(k.totals.portions, 'portion')} from ${plural(k.totals.orders, 'order')} · ${plural(k.totals.subscriptionDeliveries, 'meal plan delivery', 'meal plan deliveries')}`,
  )
  const { doc } = s

  if (k.allergies.length) {
    const text = `Allergy check: ${k.allergies.map((a) => `${a.pet} (${a.owner}) can't have ${a.allergies.join(', ')}`).join('; ')}.`
    doc.font('bold').fontSize(9.5)
    const h = doc.heightOfString(text, { width: s.width - 20 }) + 16
    s.room(h + 8)
    const y = doc.y
    doc.roundedRect(LEFT, y, s.width, h, 6).fill('#FDECEC')
    doc.fillColor('#9B1C1C').text(text, LEFT + 10, y + 8, { width: s.width - 20 })
    doc.y = y + h + 10
  }

  s.heading('Dishes to cook', plural(k.totals.portions, 'portion'))
  if (k.dishes.length) {
    s.table(
      [{ label: 'Dish', width: 6 }, { label: 'Orders', width: 1.4, align: 'right' }, { label: 'Portions', width: 1.6, align: 'right' }],
      k.dishes.map((d) => [
        { main: d.name, sub: d.dailyCapacity ? `${d.quantity} of ${d.dailyCapacity} daily limit` : undefined },
        String(d.orders),
        { main: String(d.quantity) },
      ]),
    )
  } else s.para('No one-off orders for this day yet.')

  s.heading('Meal plan deliveries', plural(k.totals.subscriptionDeliveries, 'delivery', 'deliveries'))
  if (k.plans.length) {
    s.table(
      [{ label: 'Plan', width: 7.4 }, { label: 'Deliveries', width: 1.6, align: 'right' }],
      k.plans.map((p) => [{ main: p.name, sub: p.dishes.length ? `Includes ${p.dishes.join(', ')}` : 'No dishes set on this plan' }, { main: String(p.deliveries) }]),
    )
  } else s.para('No subscription deliveries this day.')

  if (k.sized.length) {
    s.heading('Sized meals to portion', plural(k.sized.reduce((n, r) => n + r.meals, 0), 'meal'))
    s.table(
      [{ label: 'Size', width: 3.6 }, { label: 'Style', width: 2.4 }, { label: 'Meals', width: 1, align: 'right' }, { label: 'g each', width: 1.2, align: 'right' }, { label: 'Total', width: 1.4, align: 'right' }],
      k.sized.map((r) => [
        { main: r.size, sub: r.dish },
        { main: r.style, sub: r.addons ? `+ ${r.addons}` : undefined, bold: false },
        String(r.meals),
        `${r.mealGrams} g`,
        { main: kg(r.totalGrams) },
      ]),
    )
    s.heading('Raw ingredients to weigh')
    if (k.ingredients.length) {
      for (const g of k.ingredientParts) {
        const raw = Math.round(g.lines.filter((l) => l.unit !== 'ml' && !l.makes).reduce((n, l) => n + l.grams, 0))
        s.table([{ label: `${g.label} · ${kg(raw)} raw`, width: 6 }, { label: 'Amount', width: 3, align: 'right' }], g.lines.map((i) => [i.makes ? `Makes: ${i.name.toLowerCase()}` : i.name, i.makes ? amt(i.grams, i.unit) : { main: amt(i.grams, i.unit) }]))
      }
      s.para('Gravy and rice are cooked apart, each with its own water. Rice only counts for gravy + rice meals.')
    } else s.para('Add the recipe under Dishes → Sizes & prices to see quantities here.')
  }

  if (k.batches.length) {
    s.heading('Recipe for each order', plural(k.batches.length, 'bag'))
    for (const b of k.batches) {
      const tag = b.kind === 'subscription' ? ' · Plan' : b.trial ? ' · Trial' : ''
      const title = `${b.customer}${tag}`
      const sub = `${b.dogs.length ? `${b.dogs.join(', ')} · ` : ''}${b.dish} · ${b.size} · ${b.style} · ${b.meals} × ${b.mealGrams} g`
      s.room(70)
      doc.font('bold').fontSize(10.5).fillColor(ink).text(title, LEFT, doc.y, { width: s.width })
      doc.font('regular').fontSize(8.5).fillColor(muted).text(sub, LEFT, doc.y + 1, { width: s.width })
      doc.y += 4
      if (b.hasRecipe) {
        for (const g of b.parts) {
          s.table(
            [{ label: `${g.label} (raw)`, width: 5 }, { label: 'Per meal', width: 2, align: 'right' }, { label: 'Total', width: 2, align: 'right' }],
            g.lines.map((i: { name: string; perMeal: number; total: number; unit: string; makes?: boolean }) => [i.makes ? `Makes: ${i.name.toLowerCase()}` : i.name, `${i.perMeal} ${i.unit === 'ml' ? 'ml' : 'g'}`, { main: amt(i.total, i.unit) }]),
          )
        }
      } else s.para('No recipe set for this dish. Add it under Dishes → Sizes & prices.')
      if (b.addons.length) {
        s.para(`Add-ons: ${b.addons.map((a: { name: string; ingredient: string; perMeal: number | null; total: number | null }) => `${a.name}${a.total ? ` (${a.perMeal} g × ${b.meals} = ${kg(a.total)} ${a.ingredient})` : ''}`).join('; ')}`, { color: ink, size: 9 })
      }
    }
  }

  if (k.addons.length) {
    s.heading('Add-ons to prepare', 'Extras customers picked')
    s.table(
      [{ label: 'Add-on', width: 5 }, { label: 'How many', width: 2, align: 'right' }, { label: 'Total', width: 2, align: 'right' }],
      k.addons.map((a) => [
        { main: a.name, sub: a.dish },
        `${a.count} ${a.perMeal ? (a.count === 1 ? 'meal' : 'meals') : a.count === 1 ? 'portion' : 'portions'}`,
        a.grams ? { main: kg(a.grams) } : '—',
      ]),
    )
    if (k.addonIngredients.length) {
      s.heading('Extra ingredients to weigh', 'On top of the recipes')
      s.table([{ label: 'Ingredient', width: 6 }, { label: 'Weight', width: 3, align: 'right' }], k.addonIngredients.map((i) => [i.name, { main: kg(i.grams) }]))
    }
  }

  s.heading('Packing list', plural(k.packing.length, 'bag'))
  if (k.packing.length) {
    s.table(
      [{ label: '', width: 0.5, align: 'center' }, { label: 'Customer', width: 2.6 }, { label: 'PIN', width: 1.2 }, { label: 'What goes in the bag', width: 4 }, { label: 'Note', width: 2 }],
      k.packing.map((p) => [
        { box: true },
        { main: p.customer, sub: p.kind === 'subscription' ? 'Meal plan' : undefined },
        p.pincode,
        p.items.join('\n'),
        p.note,
      ]),
    )
  } else s.para('Nothing to pack.')

  return s.finish()
}

/** The delivery run: stops by zone with address, phone, what to hand over and money to collect. */
export async function renderDeliveryPdf(d: Deliveries): Promise<Buffer> {
  const s = await startSheet(
    'Delivery run',
    d.date,
    `${plural(d.totals.stops, 'stop')} · ${d.totals.delivered} delivered · ${rupees(d.totals.toCollect)} to collect (cash or UPI)`,
  )
  if (!d.groups.length) {
    s.para('No deliveries on this day.', { size: 10 })
    return s.finish()
  }
  let n = 0
  for (const g of d.groups) {
    const due = g.stops.reduce((t, x) => t + x.amountDue, 0)
    // The route covers stops still to deliver, in the order listed.
    const route = routeUrl(g.stops.filter((x) => x.status !== 'DELIVERED'))
    s.heading(
      g.zone,
      `${plural(g.stops.length, 'stop')}${due ? ` · ${rupees(due)} to collect` : ''}`,
      route && g.stops.length > 1 ? { text: 'Route for all stops in Google Maps', url: route } : undefined,
    )
    s.table(
      [
        { label: '#', width: 0.5, align: 'center' },
        { label: 'Customer', width: 2.4 },
        { label: 'Address', width: 3.4 },
        { label: 'Items', width: 2.8 },
        { label: 'Collect', width: 1.3, align: 'right' },
      ],
      g.stops.map((x) => {
        n++
        const phone = x.customer.phone || x.address?.phone || ''
        const where = x.address
          ? [x.address.line1, x.address.line2, x.address.landmark, x.address.city, x.address.pin].filter(Boolean).join(', ')
          : 'No saved address: call the customer'
        return [
          String(n),
          { main: x.customer.name, sub: [phone, STATUS[x.status] ?? x.status, x.kind === 'subscription' ? 'Meal plan' : ''].filter(Boolean).join(' · ') },
          {
            main: where,
            sub: [x.area, x.note ? `Note: ${x.note}` : ''].filter(Boolean).join(' · ') || undefined,
            bold: false,
            link: navUrl(x.address, x.area) ? { text: 'Navigate in Google Maps', url: navUrl(x.address, x.area) } : undefined,
          },
          x.items.map((i) => `${i.quantity} × ${i.name}`).join('\n'),
          x.amountDue ? { main: rupees(x.amountDue) } : 'Paid',
        ]
      }),
    )
  }
  return s.finish()
}

// ---- Community dog food ----

type CfProduction = Awaited<ReturnType<typeof import('./communityFood.js').production>>
type CfPacking = Awaited<ReturnType<typeof import('./communityFood.js').packing>>
const SMALL: Record<string, [string, number]> = { kg: ['g', 1000], L: ['ml', 1000], tbsp: ['tsp', 3] }
/** Under 1 kg, 1 L or 1 tbsp in grams, ml and teaspoons (same as qty in admin/views/cf-lib.js). */
const qtyText = (q: number, unit: string) => {
  const [u, by] = (q > 0 && q < 1 && SMALL[unit]) || [unit, 1]
  return `${(q * by).toLocaleString('en-IN', { maximumFractionDigits: unit === 'tbsp' ? 1 : by > 1 ? 0 : 2 })} ${u}`
}
const kgText = (n: number) => `${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })} kg`

/** Community food production sheet: kg per item, recipe per vessel and the whole day's ingredients. */
export async function renderCfProductionPdf(p: CfProduction): Promise<Buffer> {
  const s = await startSheet('Community food production', p.date, `${kgText(p.total)} to cook · ${plural(p.drops, 'drop')}${p.vessels.count ? ` · ${plural(p.vessels.count, 'vessel')} of ${kgText(p.vessels.kgEach)}` : ''}${p.separate.filter((x) => x.vessel).map((x) => ` · ${x.shortName} ${plural(x.count, 'vessel')} of ${kgText(x.kgEach)}`).join('')}`)
  if (!p.items.length) s.para('Nothing to cook for this day.', { size: 11 })
  else {
    s.heading('By item')
    s.table(
      [{ label: 'Item', width: 5 }, { label: 'Kg', width: 2, align: 'right' }, { label: 'Chicken pieces', width: 2, align: 'right' }],
      [...p.items.map((i) => [{ main: i.name, sub: i.chickenNote }, kgText(i.kg), i.pieces == null ? '—' : String(i.pieces)]), [{ main: 'Total' }, { main: kgText(p.total) }, '']],
    )
    if (p.vessels.count) {
      s.heading(`${p.vessels.items.join(' + ')}: recipe for each vessel`, `${plural(p.vessels.count, 'vessel')} × ${kgText(p.vessels.kgEach)}`)
      s.table([{ label: 'Ingredient', width: 5 }, { label: 'Per vessel', width: 3, align: 'right' }, { label: 'Done', width: 1, align: 'center' }], p.vessels.lines.map((l) => [l.name, { main: qtyText(l.qty, l.unit) }, { box: true }]))
    }
    for (const x of p.separate) {
      s.room(130 + x.lines.length * 21) // the cooking steps stay on the same page as their ingredients
      s.heading(x.vessel ? `${x.shortName}: its own vessel` : `${x.name}: cook separately`, `${x.vessel ? plural(x.count, 'vessel') : plural(x.count, 'batch', 'batches')} × ${kgText(x.kgEach)}`)
      s.table([{ label: 'Ingredient', width: 5 }, { label: x.vessel ? 'Per vessel' : 'Per batch', width: 3, align: 'right' }, { label: 'Done', width: 1, align: 'center' }], x.lines.map((l) => [l.name, { main: qtyText(l.qty, l.unit) }, { box: true }]))
      if (x.note) s.para(x.note, { size: 11 })
    }
    s.heading('Whole day total')
    s.table([{ label: 'Ingredient', width: 5 }, { label: 'Total', width: 3, align: 'right' }], p.dayTotal.map((l) => [l.name, qtyText(l.qty, l.unit)]))
    if (p.lateChanges.length) {
      s.heading('Changed after production was locked')
      s.table([{ label: 'Feeder', width: 3 }, { label: 'Change', width: 6 }], p.lateChanges.map((c) => [c.spot, c.summary]))
    }
  }
  return s.finish()
}

/** Community food packing and delivery sheet, route by route. */
export async function renderCfPackingPdf(p: CfPacking): Promise<Buffer> {
  const kg = p.drops.reduce((n, d) => n + d.kg, 0)
  const s = await startSheet('Community food packing', p.date, `${plural(p.drops.length, 'drop')} · ${kgText(Math.round(kg * 100) / 100)}`)
  if (!p.drops.length) s.para('No drops for this day.', { size: 11 })
  const routes = [...new Set(p.drops.map((d) => d.route))]
  for (const r of routes) {
    const drops = p.drops.filter((d) => d.route === r)
    const runners = [...new Set(drops.map((d) => d.runner).filter(Boolean))]
    const trips = Math.max(1, ...drops.map((d) => (d as { trip?: number }).trip ?? 1))
    s.heading(r, `${plural(drops.length, 'drop')} · ${kgText(Math.round(drops.reduce((n, d) => n + d.kg, 0) * 100) / 100)}${trips > 1 ? ` · ${trips} scooter trips` : ''}${runners.length ? ` · ${runners.join(', ')}` : ''}`)
    s.table(
      [{ label: '#', width: 0.6 }, { label: 'Feeder', width: trips > 1 ? 2.7 : 3.4 }, ...(trips > 1 ? [{ label: 'Trip', width: 0.7, align: 'center' as const }] : []), { label: 'Item', width: 1.6 }, { label: 'Kg', width: 1, align: 'right' }, { label: 'Pack', width: 3.4 }, { label: 'Done', width: 0.9, align: 'center' }],
      drops.map((d, i) => [
        String(i + 1),
        { main: d.name, sub: [d.area, d.phone].filter(Boolean).join(' · '), link: d.mapUrl ? { text: 'Map', url: d.mapUrl } : undefined },
        ...(trips > 1 ? [String((d as { trip?: number }).trip ?? 1)] : []),
        d.item,
        { main: kgText(d.kg) },
        {
          main: d.packets ? [...d.packets.parts.map((x) => `${x.count} × ${x.size} kg`), d.packets.loose ? `${d.packets.loose} kg loose` : ''].filter(Boolean).join(' + ') : 'Loose',
          sub: [d.pieces != null ? `${d.pieces} chicken pieces` : '', d.packingNote, d.late.length ? `Changed late: ${d.late.join('; ')}` : ''].filter(Boolean).join(' · ') || undefined,
          bold: false,
        },
        d.deliveredAt ? '✓' : { box: true },
      ]),
    )
  }
  return s.finish()
}
