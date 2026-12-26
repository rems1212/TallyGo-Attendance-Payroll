import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import test from 'node:test'
import react from '@vitejs/plugin-react'
import { createServer } from 'vite'

test('entry and auth screens use responsive brand layouts and a current-year footer', async () => {
  const server = await createServer({
    configFile: false,
    plugins: [react()],
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  })

  try {
    const { default: CodexLogo } = await server.ssrLoadModule('/src/components/brand/CodexLogo.jsx')
    const { default: DashboardSidebarBrand } = await server.ssrLoadModule('/src/components/brand/DashboardSidebarBrand.jsx')
    const { default: TallyGoLogo } = await server.ssrLoadModule('/src/components/brand/TallyGoLogo.jsx')
    const { default: BrandFooter } = await server.ssrLoadModule('/src/components/brand/BrandFooter.jsx')
    const { default: LoadingScreen } = await server.ssrLoadModule('/src/components/ui/LoadingScreen.jsx')
    const logo = renderToStaticMarkup(createElement(CodexLogo, { compact: true }))
    const largeCodexLogo = renderToStaticMarkup(createElement(CodexLogo, { large: true }))
    const dashboardBrand = renderToStaticMarkup(createElement(DashboardSidebarBrand))
    const collapsedDashboardBrand = renderToStaticMarkup(createElement(DashboardSidebarBrand, { collapsed: true }))
    const tallyGoLogo = renderToStaticMarkup(createElement(TallyGoLogo))
    const footer = renderToStaticMarkup(createElement(BrandFooter))
    const loading = renderToStaticMarkup(createElement(LoadingScreen))

    assert.match(logo, /width="643" height="291"/)
    assert.match(logo, /class="block h-10 w-\[88px\] max-w-full shrink-0 object-contain"/)
    assert.match(largeCodexLogo, /class="block h-20 w-48 max-w-full shrink-0 object-contain"/)
    assert.match(dashboardBrand, /bg-white/)
    assert.match(dashboardBrand, /alt="TallyGo"/)
    assert.match(dashboardBrand, /TallyGo/)
    assert.doesNotMatch(dashboardBrand, /<p\b|Attendance &amp; Payroll/)
    assert.doesNotMatch(dashboardBrand, /The Codex/)
    assert.match(collapsedDashboardBrand, /lg:flex/)
    assert.match(collapsedDashboardBrand, /src="\/favicon\.png"/)
    assert.match(collapsedDashboardBrand, /h-8 w-8/)
    assert.doesNotMatch(collapsedDashboardBrand, /The Codex/)
    assert.match(tallyGoLogo, /alt="TallyGo"/)
    assert.match(tallyGoLogo, /width="766" height="192"/)
    assert.match(tallyGoLogo, /class="block h-12 w-48 max-w-full shrink-0 object-contain sm:h-14 sm:w-56"/)
    assert.ok(footer.includes(`© ${new Date().getFullYear()} TallyGo. All rights reserved. Design &amp; Develop By The Codex`))
    assert.match(footer, /text-center/)
    assert.match(loading, /min-h-\[28rem\]/)
    assert.match(loading, /flex-col items-center/)
    assert.match(loading, /alt="TallyGo"/)
    assert.doesNotMatch(loading, /THE CODEX - BORN TO BUILD/)
    assert.match(loading, /class="loading-footer"/)
    assert.ok(loading.includes(`© ${new Date().getFullYear()} TallyGo. All rights reserved. Design &amp; Develop By The Codex`))
    assert.doesNotMatch(loading, /loading-brand-mark|animate-.*scale|scale-.*animate/)

    for (const path of [
      'src/features/auth/EntryScreen.jsx',
      'src/features/auth/OwnerAuth.jsx',
      'src/features/auth/PasswordReset.jsx',
      'src/features/auth/SuperAdminAuth.jsx',
      'src/features/auth/WorkerAuth.jsx',
    ]) {
      const source = await readFile(new URL(`../${path}`, import.meta.url), 'utf8')
      if (path.endsWith('/EntryScreen.jsx')) {
        assert.match(source, /<CodexLogo large \/>/, `${path} should use the larger Codex logo`)
      } else if (
        path.endsWith('/OwnerAuth.jsx')
        || path.endsWith('/PasswordReset.jsx')
        || path.endsWith('/WorkerAuth.jsx')
      ) {
        assert.match(source, /<TallyGoLogo \/>/, `${path} should use the TallyGo logo`)
        assert.doesNotMatch(source, /<CodexLogo compact \/>/, `${path} should not show the Codex logo`)
      } else {
        assert.match(source, /<CodexLogo compact \/>/, `${path} should use the fixed compact logo`)
      }
      if (path.endsWith('/PasswordReset.jsx')) {
        assert.match(source, />\s*Go Back\s*</, `${path} should have a Go Back button`)
        assert.match(source, /text-center/, `${path} should center its Go Back button`)
      }
      if (
        path.endsWith('/EntryScreen.jsx')
        || path.endsWith('/OwnerAuth.jsx')
        || path.endsWith('/PasswordReset.jsx')
        || path.endsWith('/WorkerAuth.jsx')
      ) {
        assert.match(source, /<BrandFooter \/>/, `${path} should show the dynamic footer`)
      }
      assert.match(source, /items-center/, `${path} should align content to the center`)
      if (path.endsWith('/EntryScreen.jsx')) {
        assert.match(source, /my-auto/, `${path} should center its card above the footer`)
      } else if (
        path.endsWith('/OwnerAuth.jsx')
        || path.endsWith('/PasswordReset.jsx')
        || path.endsWith('/WorkerAuth.jsx')
      ) {
        assert.match(source, /my-auto/, `${path} should center its card above the footer`)
      } else {
        assert.match(source, /items-center justify-center/, `${path} should center its auth card`)
      }
      assert.doesNotMatch(source, /animate-[^\s"'`]*scale|scale-[^\s"'`]*/, `${path} must not scale the logo on mount`)
    }

    for (const path of [
      'src/features/auth/OwnerDashboard.jsx',
      'src/features/auth/WorkerDashboard.jsx',
      'src/features/auth/SuperAdminDashboard.jsx',
    ]) {
      const source = await readFile(new URL(`../${path}`, import.meta.url), 'utf8')
      assert.match(source, /<DashboardSidebarBrand/, `${path} should use the shared dashboard brand`)
      assert.doesNotMatch(source, /CodexLogo|Design &amp; Develop by The Codex/, `${path} should remove the old sidebar branding`)
      assert.match(source, /dashboard-sidebar[^\n]*overflow-hidden/, `${path} should keep its sidebar from scrolling`)
      assert.doesNotMatch(source, /dashboard-sidebar[^\n]*overflow-y-auto/, `${path} should not add a sidebar scrollbar`)
    }

    const html = await readFile(new URL('../index.html', import.meta.url), 'utf8')
    const css = await readFile(new URL('../src/index.css', import.meta.url), 'utf8')
    const viteConfig = await readFile(new URL('../vite.config.js', import.meta.url), 'utf8')
    assert.match(css, /@media \(max-height: 760px\)/)
    assert.match(css, /@media \(max-height: 420px\)/)
    assert.match(html, /name="theme-color" content="#ffffff"/)
    assert.match(viteConfig, /theme_color: '#ffffff'/)
    assert.match(viteConfig, /background_color: '#ffffff'/)
  } finally {
    await server.close()
  }
})
