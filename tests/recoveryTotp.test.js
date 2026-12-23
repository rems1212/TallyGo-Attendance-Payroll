import test from 'node:test'
import assert from 'node:assert/strict'
import { createRecoveryTotpUri } from '../src/utils/recoveryTotp.js'

test('recovery authenticator QR payload contains a standard TOTP enrollment URI', () => {
  const secret = 'JBSWY3DPEHPK3PXP'
  const uri = createRecoveryTotpUri(secret, 'admin@example.com')
  const parsed = new URL(uri)

  assert.equal(parsed.protocol, 'otpauth:')
  assert.equal(parsed.hostname, 'totp')
  assert.equal(decodeURIComponent(parsed.pathname.slice(1)), 'TallyGo:admin@example.com')
  assert.equal(parsed.searchParams.get('secret'), secret)
  assert.equal(parsed.searchParams.get('issuer'), 'TallyGo')
  assert.equal(parsed.searchParams.get('algorithm'), 'SHA1')
  assert.equal(parsed.searchParams.get('digits'), '6')
  assert.equal(parsed.searchParams.get('period'), '30')
})
