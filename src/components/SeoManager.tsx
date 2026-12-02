import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { API_BASE } from '../lib/api'

/** Tags already fetched this visit, by path. */
const cache = new Map<string, string>()

/**
 * Keeps the page title, description, link-preview tags and Google data in step with the page
 * being viewed. The website's index.php writes the right tags for the first page (that's what
 * WhatsApp, Facebook and Google read); this swaps them as people move around inside the app.
 */
export default function SeoManager() {
  const { pathname } = useLocation()

  useEffect(() => {
    // The server already wrote the tags for the page that was opened.
    if (document.documentElement.dataset.seoPath === pathname) return
    delete document.documentElement.dataset.seoPath
    let cancelled = false
    const apply = (head: string) => {
      if (cancelled) return
      document.head.querySelectorAll('[data-seo]').forEach((el) => el.remove())
      document.head.insertAdjacentHTML('beforeend', head)
    }
    const hit = cache.get(pathname)
    if (hit) return apply(hit)
    fetch(`${API_BASE}/api/seo/page?path=${encodeURIComponent(pathname)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((body: { data?: { head?: string } }) => {
        const head = body?.data?.head
        if (typeof head !== 'string' || !head) return
        cache.set(pathname, head)
        apply(head)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [pathname])

  return null
}
