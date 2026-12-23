import test from 'node:test'
import assert from 'node:assert/strict'
import { prepareSuperAdminMfa } from '../src/utils/superAdminMfa.js'

test('re-login challenges an existing verified TOTP factor instead of enrolling', async () => {
  const calls = []
  const factor = { id: 'existing-factor', status: 'verified' }
  const challenge = { id: 'challenge-id' }
  const mfa = {
    listFactors: async () => {
      calls.push('list')
      return { data: { totp: [factor] }, error: null }
    },
    challenge: async ({ factorId }) => {
      calls.push(`challenge:${factorId}`)
      return { data: challenge, error: null }
    },
    unenroll: async () => {
      calls.push('unenroll')
      return { error: null }
    },
    enroll: async () => {
      calls.push('enroll')
      return { data: null, error: null }
    },
  }

  const result = await prepareSuperAdminMfa(mfa)

  assert.deepEqual(result, { factor, challenge, setup: null })
  assert.deepEqual(calls, ['list', 'challenge:existing-factor'])
})

test('stale unverified TOTP factors are removed before a fresh enrollment', async () => {
  const calls = []
  const enrollment = { id: 'new-factor', totp: { secret: 'secret' } }
  const mfa = {
    listFactors: async () => ({
      data: {
        totp: [{ id: 'stale-factor', status: 'unverified' }],
      },
      error: null,
    }),
    unenroll: async ({ factorId }) => {
      calls.push(`unenroll:${factorId}`)
      return { error: null }
    },
    enroll: async (options) => {
      calls.push(`enroll:${options.friendlyName}`)
      return { data: enrollment, error: null }
    },
  }

  const result = await prepareSuperAdminMfa(mfa)

  assert.deepEqual(result, { factor: enrollment, challenge: null, setup: enrollment })
  assert.deepEqual(calls, ['unenroll:stale-factor', 'enroll:TallyGo Super Admin'])
})

test('failed stale-factor cleanup prevents enrollment and surfaces the error', async () => {
  const cleanupError = new Error('Factor cleanup failed')
  let enrollmentCalled = false
  const mfa = {
    listFactors: async () => ({
      data: { totp: [{ id: 'stale-factor', status: 'unverified' }] },
      error: null,
    }),
    unenroll: async () => ({ error: cleanupError }),
    enroll: async () => {
      enrollmentCalled = true
      return { data: null, error: null }
    },
  }

  await assert.rejects(prepareSuperAdminMfa(mfa), cleanupError)
  assert.equal(enrollmentCalled, false)
})
