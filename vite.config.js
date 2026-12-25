import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

function isPrivilegedKey(value) {
  if (value.startsWith('sb_secret_')) return true

  const payload = value.split('.')[1]
  if (!payload) return false

  try {
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')).role === 'service_role'
  } catch {
    return false
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const privilegedVariable = Object.entries(env).find(([, value]) => isPrivilegedKey(value))
  if (privilegedVariable) {
    throw new Error(`Refusing to bundle a privileged Supabase key from ${privilegedVariable[0]}.`)
  }

  const base = mode === 'github-pages' ? '/TallyGo-Attendance-Payroll/' : '/'

  return {
    base,
    plugins: [
      react(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'favicon.ico',
          'favicon.png',
          'apple-touch-icon.png',
          'icon-192.png',
          'icon-512.png',
          'icon-512-maskable.png',
          'codex-logo.png',
          'codex-logo.svg',
          'payment-qr.jpeg'
        ],
        manifest: {
          name: 'TallyGo - Attendance & Payroll',
          short_name: 'TallyGo',
          description: 'Smart staff attendance, geofence selfie and auto-payroll',
          theme_color: '#ffffff',
          background_color: '#ffffff',
          display: 'standalone',
          start_url: base,
          icons: [
            { src: `${base}icon-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: `${base}icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: `${base}icon-512-maskable.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' }
          ]
        },
        workbox: {
          navigateFallbackDenylist: [/^\/master-control/]
        }
      })
    ]
  }
})
