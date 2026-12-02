import { z } from 'zod'
import { badRequest } from './http.js'

/**
 * Add-ons the owner sets up per dish ("Extra chicken", "Extra vegetables"), in groups. A group can
 * be required (pick at least one) and allow one or several picks, so it also works for a choice
 * like "Gravy only / with rice". Each option has a price (paise per portion, or per meal for a dish
 * priced by dog weight, where it can differ per weight band) and optionally the grams of an
 * ingredient it adds, which the kitchen sheet and stock use.
 */

const paise = z.number().int('Prices are whole paise').min(0).max(10_000_000)
const grams = z.number().min(0).max(10000)
const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50) || 'addon'

const optionSchema = z
  .object({
    id: z.string().trim().max(60).regex(/^[a-z0-9-]*$/).optional(),
    name: z.string().trim().min(1, 'Give each add-on a name').max(60),
    price: paise.default(0),
    /** Grams it adds per portion (per meal for a sized dish); null = nothing for the kitchen to weigh. */
    grams: grams.nullable().default(null),
    /** What the kitchen weighs out and stock takes off ("Boneless chicken cubes"). Defaults to the name. */
    ingredient: z.string().trim().max(80).nullable().default(null),
    /** Dishes priced by dog weight: price and grams per meal for each weight band. */
    sizes: z.record(z.string().max(60), z.object({ price: paise, grams: grams.nullable().default(null) }).strict()).optional(),
    isActive: z.boolean().default(true),
  })
  .strict()

const groupSchema = z
  .object({
    id: z.string().trim().max(60).regex(/^[a-z0-9-]*$/).optional(),
    name: z.string().trim().min(1, 'Give each group a name').max(60),
    /** Customers must pick at least one. */
    required: z.boolean().default(false),
    /** Customers can pick more than one. */
    multiple: z.boolean().default(true),
    options: z.array(optionSchema).min(1, 'Add at least one option to each group').max(20),
  })
  .strict()

export const addonsSchema = z
  .array(groupSchema)
  .max(10)
  .transform((groups) => {
    // Ids stay the same across edits (carts and orders refer to them); new ones come from the name.
    // Option ids are unique across the whole dish, so a customer's pick is just a list of them.
    const fresh = (used: Set<string>, name: string) => {
      const base = slug(name)
      let id = base
      for (let n = 2; used.has(id); n++) id = `${base}-${n}`
      used.add(id)
      return id
    }
    const groupIds = new Set(groups.map((g) => g.id).filter(Boolean) as string[])
    const optionIds = new Set(groups.flatMap((g) => g.options.map((o) => o.id)).filter(Boolean) as string[])
    return groups.map((g) => ({
      ...g,
      id: g.id || fresh(groupIds, g.name),
      options: g.options.map((o) => ({ ...o, id: o.id || fresh(optionIds, o.name) })),
    }))
  })
  .superRefine((groups, ctx) => {
    const seen = new Set<string>()
    for (const o of groups.flatMap((g) => g.options)) {
      if (seen.has(o.id)) ctx.addIssue({ code: 'custom', message: `Two add-ons share the id ${o.id}.` })
      seen.add(o.id)
    }
  })

export type AddonGroup = z.output<typeof addonsSchema>[number]

/** What a customer picked: option ids. */
export const addonChoice = z.array(z.string().min(1).max(60)).max(30)

/** An add-on as it was ordered, kept on the order line. price is per portion (per meal for sized dishes). */
export interface ResolvedAddon {
  groupId: string
  group: string
  id: string
  name: string
  price: number
  grams: number | null
  ingredient: string | null
}

/** Reads a stored addons column; [] for none (or anything unreadable). */
export function readAddons(value: unknown): AddonGroup[] {
  if (!value) return []
  const parsed = addonsSchema.safeParse(value)
  return parsed.success ? parsed.data : []
}

/** What the menu shows: only options on offer, and not the kitchen's ingredient names. */
export function publicAddons(groups: AddonGroup[]) {
  return groups
    .map((g) => ({
      id: g.id,
      name: g.name,
      required: g.required,
      multiple: g.multiple,
      options: g.options
        .filter((o) => o.isActive)
        .map((o) => ({ id: o.id, name: o.name, price: o.price, grams: o.grams, ...(o.sizes ? { sizes: o.sizes } : {}) })),
    }))
    .filter((g) => g.options.length > 0)
}

/**
 * Checks the picked add-ons against the dish (each one on offer, one per single-choice group, the
 * required groups answered) and returns them priced, for a size when the dish is priced by weight.
 */
export function resolveAddons(groups: AddonGroup[], choice: string[] | null | undefined, dishName: string, sizeId?: string): ResolvedAddon[] {
  const picked = new Set(choice ?? [])
  const out: ResolvedAddon[] = []
  for (const g of groups) {
    const active = g.options.filter((o) => o.isActive)
    const mine = active.filter((o) => picked.has(o.id))
    for (const o of mine) picked.delete(o.id)
    if (!g.multiple && mine.length > 1) throw badRequest(`Pick one ${g.name.toLowerCase()} for ${dishName}.`, [{ path: 'addons', message: `Pick one ${g.name}` }])
    if (g.required && active.length > 0 && mine.length === 0) {
      throw badRequest(`Choose ${g.name.toLowerCase()} for ${dishName}.`, [{ path: 'addons', message: `Choose ${g.name}` }])
    }
    for (const o of mine) {
      const bySize = sizeId ? o.sizes?.[sizeId] : undefined
      out.push({
        groupId: g.id,
        group: g.name,
        id: o.id,
        name: o.name,
        price: bySize ? bySize.price : o.price,
        // A size with only a price set keeps the add-on's usual grams.
        grams: bySize?.grams ?? o.grams,
        ingredient: o.ingredient || o.name,
      })
    }
  }
  if (picked.size > 0) {
    throw badRequest(`An add-on you picked for ${dishName} is no longer available. Please choose again.`, [{ path: 'addons', message: 'Choose again' }])
  }
  return out
}

export const addonsPrice = (a: ResolvedAddon[] | null | undefined) => (a ?? []).reduce((n, x) => n + x.price, 0)
export const addonsText = (a: ResolvedAddon[]) => a.map((x) => x.name).join(' · ')
/** Identifies a cart line: the same dish with other add-ons is another line. */
export const addonsKey = (a: { id: string }[] | string[]) => [...a.map((x) => (typeof x === 'string' ? x : x.id))].sort().join(',')
/** The order line's name: "Chicken Bowl · Extra chicken · Extra vegetables" (shown on invoices too). */
export const withAddonsName = (name: string, a: ResolvedAddon[]) => (a.length ? `${name} · ${addonsText(a)}` : name)

/** Grams of each add-on ingredient for this many portions (or meals). */
export function addonGrams(a: ResolvedAddon[] | null | undefined, units: number) {
  return (a ?? []).filter((x) => x.grams && x.grams > 0).map((x) => ({ ingredient: x.ingredient || x.name, addon: x.name, grams: x.grams! * units }))
}

/** A list for a JSONB column (node-postgres would otherwise send a JS array as a Postgres array); empty = NULL. */
export const jsonList = (a: unknown[] | null | undefined) => (a && a.length ? JSON.stringify(a) : null)
