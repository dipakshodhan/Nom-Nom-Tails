/** The customer's notification choices (Profile > Notifications), kept on this device. */
export const PREFS_KEY = 'nom_nom_notifications'

export type NotificationPrefs = { orderUpdates: boolean; deliveryUpdates: boolean; promotions: boolean; newDishes: boolean }

export const DEFAULT_PREFS: NotificationPrefs = { orderUpdates: true, deliveryUpdates: true, promotions: false, newDishes: true }

export function notificationPrefs(): NotificationPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (raw) return { ...DEFAULT_PREFS, ...JSON.parse(raw) }
  } catch {
    /* ignore */
  }
  return DEFAULT_PREFS
}

/** Whether an update of this type should pop up. Everything stays in the Notifications list either way. */
export function wantsPopup(type: string, prefs: NotificationPrefs) {
  if (type === 'ORDER_IN_DELIVERY' || type === 'ORDER_DELIVERED' || type === 'ORDER_READY_FOR_DELIVERY') return prefs.deliveryUpdates
  if (type.startsWith('ORDER_') || type.startsWith('SUBSCRIPTION_')) return prefs.orderUpdates
  if (type === 'ANNOUNCEMENT') return prefs.promotions
  return true
}
