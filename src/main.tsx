import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './index.css'

async function start() {
  // Demo mode: serve the API from in-browser sample data so the app runs without the backend.
  if (import.meta.env.VITE_DEMO === 'true') {
    const { installDemoApi } = await import('./demo/installDemoApi')
    installDemoApi()
  }
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}

// When a new version of the app takes over (after a deploy), reload once so the page matches it.
if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
  let reloaded = false
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloaded) return
    reloaded = true
    window.location.reload()
  })
}

start()
