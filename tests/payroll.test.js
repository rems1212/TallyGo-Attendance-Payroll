import test from 'node:test'
import assert from 'node:assert/strict'
import {
  calculateLateMinutes,
  calculateOvertimeMinutes,
  calculatePerMinuteRate,
} from '../src/utils/payroll.js'

test('overtime includes the full grace-period minutes after the threshold is exceeded', () => {
  assert.equal(calculateOvertimeMinutes('2026-12-17T13:00:00.000Z', '2026-12-17', '09:00', '18:00', 30), 0)
  assert.equal(calculateOvertimeMinutes('2026-12-17T13:01:00.000Z', '2026-12-17', '09:00', '18:00', 30), 31)
  assert.equal(calculateOvertimeMinutes('2026-12-17T13:30:00.000Z', '2026-12-17', '09:00', '18:00', 30), 60)
})

test('overtime handles a shift ending on the following calendar day', () => {
  assert.equal(calculateOvertimeMinutes('2026-12-18T01:00:00.000Z', '2026-12-17', '22:00', '06:00', 30), 0)
  assert.equal(calculateOvertimeMinutes('2026-12-18T01:01:00.000Z', '2026-12-17', '22:00', '06:00', 30), 31)
})

test('late-coming allowance applies only after the configured threshold', () => {
  assert.equal(calculateLateMinutes('2026-12-17T03:30:00.000Z', '2026-12-17', '09:00', 30), 0)
  assert.equal(calculateLateMinutes('2026-12-17T04:01:00.000Z', '2026-12-17', '09:00', 30), 31)
})

test('per-minute overtime rate uses salary divisor and shift hours without early rounding', () => {
  assert.equal(calculatePerMinuteRate(30000, 'fixed30', 2026, 12, 8), 1000 / 8 / 60)
  assert.equal(calculatePerMinuteRate(29000, 'actual', 2024, 2, 8), 1000 / 8 / 60)
})
