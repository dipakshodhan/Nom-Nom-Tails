import type { createBrowserRouter } from 'react-router-dom'
import { pawTrail } from './pawFx'

type AppRouter = ReturnType<typeof createBrowserRouter>

/** The bottom-bar tabs: moving between them cross-fades instead of sliding. */
const TABS = new Set(['/', '/premium', '/cart', '/kindness', '/profile'])

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

/** Position of the current history entry, so Back and Forward slide the right way. */
const historyIndex = (): number => {
  const idx = (window.history.state as { idx?: unknown } | null)?.idx
  return typeof idx === 'number' ? idx : 0
}

/** Only a move to another screen animates, not a search or filter change on the same one. */
function changesScreen(router: AppRouter, to: unknown): boolean {
  const current = router.state.location.pathname
  if (typeof to === 'string') {
    if (to.startsWith('?') || to.startsWith('#')) return false
    return new URL(to, `http://x${current}`).pathname !== current
  }
  const pathname = (to as { pathname?: string } | null)?.pathname
  return !!pathname && pathname !== current
}

/**
 * Smooth screen changes with the browser's View Transitions API, which phones and desktops
 * support natively (Chrome, Edge, Safari 18+, Firefox 144+). Every link and navigate() call
 * gets a transition without each one opting in, and Back plays the reverse. Browsers without
 * support, and people who ask for reduced motion, get an instant change as before.
 *
 * The kind of change is written to <html data-nav="tab|forward|back"> for the CSS in index.css.
 */
export function enableViewTransitions<R extends AppRouter>(router: R): R {
  const navigate = router.navigate.bind(router)
  router.navigate = ((to: Parameters<R['navigate']>[0], opts?: Parameters<R['navigate']>[1]) => {
    if (typeof to === 'number') return navigate(to)
    const viewTransition = opts?.viewTransition ?? (!opts?.replace && changesScreen(router, to) && !reducedMotion())
    return navigate(to, { ...opts, viewTransition })
  }) as R['navigate']

  let lastIndex = historyIndex()
  router.subscribe((state, { viewTransitionOpts }) => {
    const index = historyIndex()
    if (viewTransitionOpts) {
      const from = viewTransitionOpts.currentLocation.pathname
      const to = viewTransitionOpts.nextLocation.pathname
      const kind =
        TABS.has(from) && TABS.has(to)
          ? 'tab'
          : state.historyAction === 'POP' && index < lastIndex
            ? 'back'
            : 'forward'
      document.documentElement.dataset.nav = kind
      if (kind !== 'tab') pawTrail(kind)
    }
    lastIndex = index
  })
  return router
}
