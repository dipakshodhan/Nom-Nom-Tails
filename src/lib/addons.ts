import type { AddonGroup, AddonOption, CartItem, ChosenAddon } from '../types'

/** Helpers for dish add-ons ("Extra chicken"). The server checks and prices them again when the order is placed. */

/** Price (paise) and grams of an add-on, for a size of a dish priced by dog weight. */
export function optionFor(o: AddonOption, sizeId?: string) {
  const bySize = sizeId ? o.sizes?.[sizeId] : undefined
  return { price: bySize ? bySize.price : o.price, grams: bySize ? (bySize.grams ?? null) : (o.grams ?? null) }
}

/** The picked add-ons in menu order, priced; picks that are no longer on the menu are dropped. */
export function chosenAddons(groups: AddonGroup[] | undefined, picked: string[], sizeId?: string): ChosenAddon[] {
  const out: ChosenAddon[] = []
  for (const g of groups ?? []) {
    for (const o of g.options) {
      if (picked.includes(o.id)) out.push({ groupId: g.id, group: g.name, id: o.id, name: o.name, ...optionFor(o, sizeId) })
    }
  }
  return out
}

/** The first required group with nothing picked, if any. */
export function missingGroup(groups: AddonGroup[] | undefined, picked: string[]) {
  return (groups ?? []).find((g) => g.required && !g.options.some((o) => picked.includes(o.id))) ?? null
}

/** Whether these picks still match the menu: every one on offer, one per single-choice group, required groups answered. */
export function validPicks(groups: AddonGroup[] | undefined, picked: string[]) {
  const known = new Set((groups ?? []).flatMap((g) => g.options.map((o) => o.id)))
  if (picked.some((id) => !known.has(id))) return false
  if ((groups ?? []).some((g) => !g.multiple && g.options.filter((o) => picked.includes(o.id)).length > 1)) return false
  return !missingGroup(groups, picked)
}

/** Picks the first option of each required single-choice group, so the dish can go straight in the cart. */
export function defaultPicks(groups: AddonGroup[] | undefined) {
  return (groups ?? []).filter((g) => g.required && !g.multiple && g.options.length > 0).map((g) => g.options[0].id)
}

export const addonsPrice = (a: ChosenAddon[] | undefined | null) => (a ?? []).reduce((n, x) => n + x.price, 0)
export const addonsText = (a: ChosenAddon[] | undefined | null) => (a ?? []).map((x) => x.name).join(' · ')
export const addonsKey = (a: { id: string }[] | undefined | null) => (a ?? []).map((x) => x.id).sort().join(',')

/** One cart line: the dish's id, plus its add-ons when it has any ("bowl|extra-chicken,large"). */
export function lineId(item: Pick<CartItem, 'dish' | 'product' | 'addons'>) {
  const id = item.dish?.id ?? item.product!.id
  const key = addonsKey(item.addons)
  return key ? `${id}|${key}` : id
}
export function splitLineId(line: string) {
  const at = line.indexOf('|')
  return at < 0 ? { id: line, key: '' } : { id: line.slice(0, at), key: line.slice(at + 1) }
}
