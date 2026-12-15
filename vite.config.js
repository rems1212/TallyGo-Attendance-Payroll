import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon-192.png', 'icon-512.png', 'codex-logo.png', 'codex-logo.svg'],
      manifest: {
        name: 'TallyGo - Attendance & Payroll',
        short_name: 'TallyGo',
        description: 'Smart staff attendance, geofence selfie and auto-payroll',
        theme_color: '#0B0D12',
        background_color: '#F4F6FA',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' }
        ]
      },
      workbox: {
        navigateFallbackDenylist: [/^\/master-control/]
      }
    })
  ],
})
