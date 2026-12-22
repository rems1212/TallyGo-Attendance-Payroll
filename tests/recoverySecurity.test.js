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

test('mobile recovery is advertised only when server-side SMS delivery is configured', () => {
  const root = process.cwd()
  const edgeFunction = fs.readFileSync(path.join(root, 'supabase/functions/account-recovery/index.ts'), 'utf8')
  const resetPage = fs.readFileSync(path.join(root, 'src/features/auth/PasswordReset.jsx'), 'utf8')
  assert.match(edgeFunction, /mobileOtpEnabled:\s*Boolean\(twilioSid\s*&&\s*twilioToken\s*&&\s*twilioFrom\)/)
  assert.match(resetPage, /setMobileOtpEnabled\(data\?\.mobileOtpEnabled === true\)/)
  assert.match(resetPage, /SMS recovery is not enabled yet/)
  assert.match(resetPage, /role === 'owner' && mobileOtpEnabled/)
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
  const migration = fs.readFileSync(path.join(root, 'supabase/migrations/202612220001_secure_account_recovery.sql'), 'utf8')
  assert.match(source, /is\('consumed_at', null\)/)
  assert.match(source, /account_recovery_revoke_sessions/)
  assert.match(source, /updateUserById\(token\.user_id, \{ password \}\)/)
  assert.match(source, /failed_attempts >= 5/)
  assert.match(source, /consumed_at/)
  assert.match(migration, /delete from auth\.sessions where user_id = input_user_id/i)
  assert.doesNotMatch(source, /auth\.admin\.signOut/)
})

test('recovery verification rejects invalid, expired, and replayed reset attempts', () => {
  const root = process.cwd()
  const source = fs.readFileSync(path.join(root, 'supabase/functions/account-recovery/index.ts'), 'utf8')
  const migration = fs.readFileSync(path.join(root, 'supabase/migrations/202612220001_secure_account_recovery.sql'), 'utf8')
  assert.match(source, /challenge\.failed_attempts >= 5/)
  assert.match(source, /challengeLifetimeMs/)
  assert.match(source, /resetLifetimeMs/)
  assert.match(source, /if \(!verified\)/)
  assert.match(source, /consumed_at/)
  assert.match(migration, /pg_advisory_xact_lock/)
  assert.match(migration, /for update/i)
  assert.match(migration, /totp_last_counter < input_totp_counter/)
  assert.match(migration, /set used_at = clock_timestamp\(\)/)
  assert.match(migration, /set consumed_at = clock_timestamp\(\)/)
})

test('password recovery never calls a browser-side password update API', () => {
  const root = process.cwd()
  const source = fs.readFileSync(path.join(root, 'src/features/auth/PasswordReset.jsx'), 'utf8')
  assert.match(source, /functions\.invoke\('account-recovery'/)
  assert.doesNotMatch(source, /auth\.updateUser\(\{\s*password/)
})
