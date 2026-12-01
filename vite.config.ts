import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      injectRegister: 'script',
      manifest: {
        name: 'Nom Nom Tails',
        short_name: 'NomNomTails',
        description: 'Your pet food delivery app',
        start_url: '/',
        display: 'standalone',
        background_color: '#ffffff',
        theme_color: '#ffffff',
        lang: 'en',
        scope: '/',
        icons: [
          { src: '/nomnomlogo_192.png', sizes: '192x192', type: 'image/png' },
          { src: '/nomnomlogo_512.png', sizes: '512x512', type: 'image/png' },
          { src: '/nomnomlogo_512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
    }),
  ],
})
