/** Prices come from the API in paise; show them in rupees. */
export function toRupees(paise: number) {
  return paise / 100
}
