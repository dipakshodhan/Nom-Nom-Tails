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

start()
