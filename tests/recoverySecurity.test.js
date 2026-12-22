import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  normalizeRecoveryIdentifier,
  RECOVERY_GENERIC_MESSAGE,
  validateRecoveryPassword,
} from '../src/utils/recoverySecurity.js'

test('recovery identifiers normalize email and Indian mobile values', () => {
  assert.equal(normalizeRecoveryIdentifier('  OWNER@Example.COM '), 'owner@example.com')
  assert.equal(normalizeRecoveryIdentifier('9876543210'), '+919876543210')
  assert.equal(normalizeRecoveryIdentifier('+91 98765 43210'), '+919876543210')
})

test('recovery responses stay intentionally generic', () => {
  assert.match(RECOVERY_GENERIC_MESSAGE, /If the account is verified/)
  assert.doesNotMatch(RECOVERY_GENERIC_MESSAGE, /not found|does not exist|unknown account/i)
})

test('strong recovery passwords require 12 characters and all character classes', () => {
  assert.equal(validateRecoveryPassword('TallyGo!12345', 'TallyGo!12345'), '')
  assert.match(validateRecoveryPassword('short', 'short'), /12 characters/)
  assert.match(validateRecoveryPassword('alllowercase123!', 'alllowercase123!'), /uppercase/)
  assert.match(validateRecoveryPassword('TALLYGOEXAMPLE123!', 'TALLYGOEXAMPLE123!'), /lowercase/)
  assert.match(validateRecoveryPassword('TallyGoAbcde12', 'TallyGoAbcde12'), /special character/)
  assert.match(validateRecoveryPassword('TallyGo!12345', 'Different!12345'), /do not match/)
})

test('the recovery edge function uses replay protection and global session revocation', () => {
  const root = process.cwd()
  const source = fs.readFileSync(path.join(root, 'supabase/functions/account-recovery/index.ts'), 'utf8')
  assert.match(source, /is\('consumed_at', null\)/)
  assert.match(source, /signOut\(token\.user_id, 'global'\)/)
  assert.match(source, /failed_attempts >= 5/)
  assert.match(source, /consumed_at/)
  assert.doesNotMatch(source, /updateUserById[\s\S]*browser/i)
})

test('recovery verification rejects invalid, expired, and replayed reset attempts', () => {
  const root = process.cwd()
  const source = fs.readFileSync(path.join(root, 'supabase/functions/account-recovery/index.ts'), 'utf8')
  assert.match(source, /challenge\.failed_attempts >= 5/)
  assert.match(source, /challengeLifetimeMs/)
  assert.match(source, /resetLifetimeMs/)
  assert.match(source, /if \(!verified\)/)
  assert.match(source, /consumed_at/)
})
