import test from 'node:test'
import assert from 'node:assert/strict'
import { IDLE_TIMEOUT_MS, isIdleSessionExpired } from '../src/utils/sessionTimeout.js'

test('idle sessions expire at one hour but not before the timeout', () => {
  const lastActivity = 100_000
  assert.equal(isIdleSessionExpired(lastActivity, lastActivity + IDLE_TIMEOUT_MS - 1), false)
  assert.equal(isIdleSessionExpired(lastActivity, lastActivity + IDLE_TIMEOUT_MS), true)
})

test('missing or invalid activity timestamps do not expire a session', () => {
  assert.equal(isIdleSessionExpired(Number.NaN, 1_000_000), false)
  assert.equal(isIdleSessionExpired(0, 1_000_000), false)
})
