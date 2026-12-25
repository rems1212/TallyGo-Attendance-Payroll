import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import test from 'node:test'
import react from '@vitejs/plugin-react'
import { createServer } from 'vite'

test('launch and auth shells render the same fixed-size logo without a scale animation', async () => {
  const server = await createServer({
    configFile: false,
    plugins: [react()],
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  })

  try {
    const { default: CodexLogo } = await server.ssrLoadModule('/src/components/brand/CodexLogo.jsx')
    const { default: LoadingScreen } = await server.ssrLoadModule('/src/components/ui/LoadingScreen.jsx')
    const logo = renderToStaticMarkup(createElement(CodexLogo, { compact: true }))
    const loading = renderToStaticMarkup(createElement(LoadingScreen))

    assert.match(logo, /width="643" height="291"/)
    assert.match(logo, /class="block h-10 w-\[88px\] max-w-full shrink-0 object-contain"/)
    assert.match(loading, /min-h-\[28rem\]/)
    assert.match(loading, /items-center justify-center/)
    assert.match(loading, /class="block h-10 w-\[88px\] max-w-full shrink-0 object-contain"/)
    assert.doesNotMatch(loading, /loading-brand-mark|animate-.*scale|scale-.*animate/)

    for (const path of [
      'src/features/auth/EntryScreen.jsx',
      'src/features/auth/OwnerAuth.jsx',
      'src/features/auth/PasswordReset.jsx',
      'src/features/auth/SuperAdminAuth.jsx',
      'src/features/auth/WorkerAuth.jsx',
    ]) {
      const source = await readFile(new URL(`../${path}`, import.meta.url), 'utf8')
      assert.match(source, /<CodexLogo compact \/>/, `${path} should use the fixed compact logo`)
      assert.match(source, /items-center justify-center/, `${path} should center its auth shell`)
      assert.doesNotMatch(source, /animate-[^\s"'`]*scale|scale-[^\s"'`]*/, `${path} must not scale the logo on mount`)
    }

    const html = await readFile(new URL('../index.html', import.meta.url), 'utf8')
    const viteConfig = await readFile(new URL('../vite.config.js', import.meta.url), 'utf8')
    assert.match(html, /name="theme-color" content="#ffffff"/)
    assert.match(viteConfig, /theme_color: '#ffffff'/)
    assert.match(viteConfig, /background_color: '#ffffff'/)
  } finally {
    await server.close()
  }
})
