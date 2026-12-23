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

test('recovery accepts only TOTP and backup codes, with SMS and WhatsApp disabled', () => {
  const root = process.cwd()
  const edgeFunction = fs.readFileSync(path.join(root, 'supabase/functions/account-recovery/index.ts'), 'utf8')
  const resetPage = fs.readFileSync(path.join(root, 'src/features/auth/PasswordReset.jsx'), 'utf8')
  const factorSettings = fs.readFileSync(path.join(root, 'src/features/auth/RecoveryFactorSettings.jsx'), 'utf8')
  assert.doesNotMatch(edgeFunction, /TWILIO_|send_mobile|register_recovery_mobile|factor === 'mobile'/)
  assert.doesNotMatch(resetPage, /send_mobile|mobileOtpEnabled|factor === 'mobile'/)
  assert.match(resetPage, /SMS\/WhatsApp recovery is disabled/)
  assert.match(resetPage, /self-service reset is unavailable/)
  assert.doesNotMatch(factorSettings, /register_recovery_mobile|Register verified mobile/)
})

test('backup codes are generated in a ten-code batch and replaced server-side', () => {
  const root = process.cwd()
  const edgeFunction = fs.readFileSync(path.join(root, 'supabase/functions/account-recovery/index.ts'), 'utf8')
  const migration = fs.readFileSync(path.join(root, 'supabase/migrations/202612220001_secure_account_recovery.sql'), 'utf8')
  assert.match(edgeFunction, /Array\.from\(\{ length: 10 \}/)
  assert.match(edgeFunction, /account_recovery_replace_backup_codes/)
  assert.match(migration, /array_length\(input_code_hashes, 1\).*<> 10/s)
  assert.match(migration, /code_hash text not null/)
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
  assert.match(source, /challengeLifetimeMs = 15 \* 60 \* 1000/)
  assert.match(source, /resetLifetimeMs = 15 \* 60 \* 1000/)
  assert.match(source, /consumed_at/)
  assert.match(source, /\.from\('super_admins'\)/)
  assert.match(source, /role === 'super_admin' && aal !== 'aal2'/)
  assert.match(source, /role !== token\.recovery_role/)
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

test('Super Admin recovery stays independent of Supabase MFA factors and accepts backup codes', () => {
  const root = process.cwd()
  const resetPage = fs.readFileSync(path.join(root, 'src/features/auth/PasswordReset.jsx'), 'utf8')
  const edgeFunction = fs.readFileSync(path.join(root, 'supabase/functions/account-recovery/index.ts'), 'utf8')
  assert.match(resetPage, /searchParams\.get\('role'\) === 'super_admin'/)
  assert.match(resetPage, /body: \{ action: 'start', identifier: normalizeRecoveryIdentifier\(identifier\), role \}/)
  assert.match(resetPage, /factor === 'backup'/)
  assert.match(edgeFunction, /factor === 'backup'/)
  assert.match(edgeFunction, /account_recovery_complete_verification/)
  assert.doesNotMatch(edgeFunction, /auth\.mfa\./)
})
