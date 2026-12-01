import { useEffect, useState } from 'react'

const INSTALLED_KEY = 'pwa_installed'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

function isStandalone() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    ('standalone' in window.navigator && (window.navigator as { standalone?: boolean }).standalone === true)
  )
}

/** iPhone/iPad Safari has no install prompt event; users add the app from the Share menu. */
export function isIos() {
  const ua = navigator.userAgent
  return /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1)
}

async function hasInstalledRelatedApp() {
  if (!('getInstalledRelatedApps' in navigator)) return false
  try {
    const apps = await (navigator as unknown as { getInstalledRelatedApps: () => Promise<unknown[]> }).getInstalledRelatedApps()
    return apps.length > 0
  } catch {
    return false
  }
}

export function usePwaInstall() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null)
  const [installed, setInstalled] = useState(() => isStandalone() || localStorage.getItem(INSTALLED_KEY) === 'true')

  useEffect(() => {
    if (installed) return
    hasInstalledRelatedApp().then((yes) => {
      if (yes) {
        localStorage.setItem(INSTALLED_KEY, 'true')
        setInstalled(true)
      }
    })
  }, [installed])

  useEffect(() => {
    if (installed) return
    const onPrompt = (e: Event) => {
      e.preventDefault()
      setDeferred(e as BeforeInstallPromptEvent)
    }
    const onInstalled = () => {
      localStorage.setItem(INSTALLED_KEY, 'true')
      setInstalled(true)
    }
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [installed])

  const iosManual = !installed && isIos()
  return {
    canInstall: !installed && (!!deferred || iosManual),
    /** True when installing means following the iOS Share > Add to Home Screen steps. */
    iosManual: iosManual && !deferred,
    install: async () => {
      if (!deferred) return
      await deferred.prompt()
      const { outcome } = await deferred.userChoice
      if (outcome === 'accepted') {
        localStorage.setItem(INSTALLED_KEY, 'true')
        setInstalled(true)
      }
      setDeferred(null)
    },
  }
}
