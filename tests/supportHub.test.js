import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import test from 'node:test'
import react from '@vitejs/plugin-react'
import { createServer } from 'vite'
import {
  copySupportText,
  createEmailSupportUrl,
  createErrorSnapshot,
  createSupportReferenceId,
  createWhatsAppSupportUrl,
  SUPPORT_EMAIL,
  SUPPORT_PHONE,
} from '../src/utils/supportSnapshot.js'

test('support reference IDs are deterministic, dated, and copyable', async () => {
  assert.equal(createSupportReferenceId(new Date('2026-12-26T12:00:00.000Z'), 0), 'TG-ERR-20261226-000000')
  assert.equal(createSupportReferenceId(new Date('2026-12-26T12:00:00.000Z'), 0.5), 'TG-ERR-20261226-I00000')

  const copied = []
  await copySupportText('TG-ERR-20261226-000000', { writeText: async (value) => copied.push(value) })
  assert.deepEqual(copied, ['TG-ERR-20261226-000000'])
})

test('support snapshots contain only safe metadata and exclude credentials', () => {
  const snapshot = createErrorSnapshot({
    route: '/owner/subscription?token=private',
    planStatus: 'active',
    appVersion: '1.2.3',
    timestamp: '2026-12-26T12:00:00.000Z',
    errorCode: 'SUBSCRIPTION_REQUEST_FAILED',
    orgName: 'North Shop',
    password: 'private-password',
    token: 'private-token',
    utr: '123456789012',
  })

  assert.deepEqual(Object.keys(snapshot), [
    'ref_id',
    'route',
    'plan_status',
    'app_version',
    'timestamp',
    'error_code',
    'org_name_if_safe',
  ])
  assert.equal(snapshot.route, '/owner/subscription')
  assert.equal(snapshot.org_name_if_safe, 'North Shop')
  assert.doesNotMatch(JSON.stringify(snapshot), /private-password|private-token|123456789012|password|token|utr/i)

  const unsafe = createErrorSnapshot({
    errorCode: 'UTR_123456789012',
    orgName: 'SecretToken91827364',
    timestamp: '2026-12-26T12:00:00.000Z',
    appVersion: '1.2.3-token-secret',
  })
  assert.equal(unsafe.error_code, null)
  assert.equal(unsafe.org_name_if_safe, null)
  assert.equal(unsafe.app_version, 'unknown')
  for (const sensitiveName of [
    'password reset',
    'session 729104',
    'jwt token',
    'cookie value',
    'abcd-1234-efgh',
    'unknown-secret-9f8a2c71',
  ]) {
    assert.equal(createErrorSnapshot({
      orgName: sensitiveName,
      timestamp: '2026-12-26T12:00:00.000Z',
    }).org_name_if_safe, null, sensitiveName)
  }
  assert.equal(createErrorSnapshot({
    errorCode: '123456',
    timestamp: '2026-12-26T12:00:00.000Z',
  }).error_code, null)
  assert.equal(createErrorSnapshot({
    errorCode: 'UNEXPECTED_SECRET_CODE',
    timestamp: '2026-12-26T12:00:00.000Z',
  }).error_code, null)
  assert.throws(() => createErrorSnapshot({
    timestamp: '2026-12-26T12:00:00.000Z',
    referenceId: 'private-token',
  }), /valid support reference ID/)
})

test('support contact URLs target the configured channels and prefill the safe snapshot', () => {
  const snapshot = createErrorSnapshot({
    route: '/staff/camera',
    planStatus: 'trial',
    appVersion: '1.2.3',
    timestamp: '2026-12-26T12:00:00.000Z',
    errorCode: 'WORKER_ATTENDANCE_FAILED',
  })
  const whatsApp = new URL(createWhatsAppSupportUrl(snapshot))
  const email = new URL(createEmailSupportUrl(snapshot))

  assert.equal(whatsApp.origin + whatsApp.pathname, 'https://wa.me/916355293096')
  assert.match(whatsApp.searchParams.get('text'), new RegExp(snapshot.ref_id))
  assert.match(whatsApp.searchParams.get('text'), /Do not add passwords, tokens, cookies, secrets, or payment details/)
  assert.equal(email.protocol, 'mailto:')
  assert.equal(email.pathname, SUPPORT_EMAIL)
  assert.match(email.searchParams.get('body'), new RegExp(snapshot.ref_id))
  assert.equal(SUPPORT_PHONE, '6355293096')
})

test('support hub renders contact actions, three policy entries, and an accessible scrollable dialog', async () => {
  const server = await createServer({
    configFile: false,
    plugins: [react()],
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  })

  try {
    const { default: SupportHub } = await server.ssrLoadModule('/src/components/support/SupportHub.jsx')
    const { default: ErrorSupportCard } = await server.ssrLoadModule('/src/components/support/ErrorSupportCard.jsx')
    const { default: StatusModal } = await server.ssrLoadModule('/src/components/ui/StatusModal.jsx')
    const markup = renderToStaticMarkup(createElement(SupportHub, {
      open: true,
      onClose: () => {},
      orgName: 'North Shop',
      planStatus: 'active',
    }))
    const pageMarkup = renderToStaticMarkup(createElement(SupportHub, {
      presentation: 'page',
      orgName: 'North Shop',
      planStatus: 'active',
    }))
    const errorCard = renderToStaticMarkup(createElement(ErrorSupportCard, { orgName: 'North Shop' }))
    const statusModal = renderToStaticMarkup(createElement(StatusModal, {
      open: true,
      title: 'Unable to continue',
      message: 'Invalid login credentials',
      onClose: () => {},
      actionLabel: 'Try again',
    }))

    assert.match(markup, /role="dialog"/)
    assert.match(markup, /aria-modal="true"/)
    assert.match(markup, /max-h-\[85dvh\]/)
    assert.match(markup, /overflow-y-auto/)
    assert.match(markup, /Privacy Policy/)
    assert.match(markup, /Usage Policy/)
    assert.match(markup, /Commercial Policy/)
    assert.doesNotMatch(pageMarkup, /role="dialog"|aria-modal="true"/)
    assert.doesNotMatch(pageMarkup, /Owner support/)
    assert.match(pageMarkup, /Support Hub/)
    assert.ok(pageMarkup.indexOf('Support Hub') < pageMarkup.indexOf('Contact support or share a safe technical snapshot.'))
    assert.match(pageMarkup, /Privacy Policy/)
    assert.match(pageMarkup, /Need Help\? Send Error Snapshot/)
    assert.match(errorCard, /Need Help\? Send Error Snapshot/)
    assert.match(errorCard, /Copy Ref ID/)
    assert.match(errorCard, /WhatsApp Support/)
    assert.match(errorCard, /Email Support/)
    assert.match(errorCard, /\+91 6355293096/)
    assert.match(errorCard, /Click On/)
    assert.match(errorCard, /Copy WhatsApp number \+91 6355293096/)
    assert.match(errorCard, /6355293096/)
    assert.match(errorCard, /thecodex1212@gmail\.com/)
    assert.match(errorCard, /https:\/\/wa\.me\/916355293096/)
    assert.match(errorCard, /mailto:thecodex1212@gmail\.com/)
    assert.match(statusModal, /max-h-\[94dvh\].*max-w-md/)
    assert.match(statusModal, /overflow-y-auto/)
    assert.match(statusModal, /Invalid login credentials/)
    assert.match(statusModal, /Try again/)
  } finally {
    await server.close()
  }
})

test('policy reducer opens each policy and returns to the hub', async () => {
  const server = await createServer({
    configFile: false,
    plugins: [react()],
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  })

  try {
    const { supportPolicies, supportViewReducer } = await server.ssrLoadModule('/src/components/support/supportPolicies.js')
    const policyText = Object.values(supportPolicies)
      .flatMap((policy) => policy.sections.map((section) => section.body))
      .join(' ')
    assert.match(policyText, /first 10 organizations per plan tier to register/i)
    assert.match(policyText, /Billing renewal or an API interruption does not by itself erase attendance already saved/)
    assert.match(policyText, /Offline check-in drafts are stored in this browser’s local storage/)
    assert.match(policyText, /does not provide background sync while closed/)
    assert.match(policyText, /shop_is_operational/)
    assert.match(policyText, /does not define refund eligibility or a refund workflow/)
    assert.doesNotMatch(policyText, /authorized managers/i)
    for (const [policyId, policy] of Object.entries(supportPolicies)) {
      assert.equal(supportViewReducer(null, { type: 'open-policy', policyId }), policyId)
      assert.equal(supportViewReducer(policyId, { type: 'back' }), null)
      assert.ok(policy.sections.length > 0)
    }
    assert.equal(supportViewReducer(null, { type: 'open-policy', policyId: 'not-a-policy' }), null)
    assert.equal(supportViewReducer('privacy', { type: 'close' }), null)
  } finally {
    await server.close()
  }
})

test('owner profile uses a two-column layout and the sidebar opens the full-page support hub', async () => {
  const source = await readFile(new URL('../src/features/auth/OwnerDashboard.jsx', import.meta.url), 'utf8')

  assert.match(source, /\['support', 'Support', 'help'\]/)
  assert.match(source, /if \(id === 'support'\) \{\s*openSupportPage\(\)/)
  assert.match(source, /presentation="page"/)
  assert.match(source, /grid w-full min-w-0 gap-5 md:grid-cols-2/)
  assert.match(source, /tab !== 'support' && \(\s*<OwnerBilling/)
  assert.doesNotMatch(source, /label="Open Support Hub"/)
  assert.match(source, /onOpenSupport=\{openSupportPage\}/)
})
