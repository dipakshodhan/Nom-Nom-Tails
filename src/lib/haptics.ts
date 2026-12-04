/** A tiny buzz on Android phones when something is added (iPhones ignore it). */
export function tap(ms = 10) {
  try {
    navigator.vibrate?.(ms)
  } catch {
    /* not allowed here */
  }
}
