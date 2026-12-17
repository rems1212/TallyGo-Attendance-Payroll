import test from 'node:test'
import assert from 'node:assert/strict'
import {
  calculateAttendanceEarnings,
  calculateLateMinutes,
  calculateOvertimeMinutes,
  calculatePerMinuteRate,
  calculateWorkedMinutes,
  formatDuration,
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

test('duration formatting keeps remaining minutes below an hour', () => {
  assert.equal(formatDuration(430), '7h 10m')
  assert.equal(formatDuration(40), '0h 40m')
  assert.equal(formatDuration(-5), '0h 0m')
})

test('worked duration floors partial minutes and rejects reversed timestamps', () => {
  assert.equal(calculateWorkedMinutes('2026-12-17T03:30:00.000Z', '2026-12-17T08:54:59.000Z'), 324)
  assert.equal(calculateWorkedMinutes('2026-12-17T08:54:00.000Z', '2026-12-17T03:30:00.000Z'), 0)
})

test('early departure pays only completed worked minutes at the unrounded minute rate', () => {
  const earnings = calculateAttendanceEarnings({
    monthlySalary: 30000,
    salaryBasis: 'fixed30',
    year: 2026,
    month: 12,
    shiftHours: 8,
    checkInTime: '2026-12-17T03:30:00.000Z',
    checkOutTime: '2026-12-17T08:54:00.000Z',
    attDate: '2026-12-17',
    shiftStart: '09:00',
    shiftEnd: '18:00',
  })

  assert.deepEqual(earnings, {
    workedMinutes: 324,
    earlyLeaveMinutes: 216,
    earnedAmount: 675,
  })
})

test('overnight early departure uses the following day shift-end timestamp', () => {
  const earnings = calculateAttendanceEarnings({
    monthlySalary: 30000,
    salaryBasis: 'fixed30',
    year: 2026,
    month: 12,
    shiftHours: 8,
    checkInTime: '2026-12-17T16:30:00.000Z',
    checkOutTime: '2026-12-17T23:00:00.000Z',
    attDate: '2026-12-17',
    shiftStart: '22:00',
    shiftEnd: '06:00',
  })

  assert.equal(earnings.workedMinutes, 390)
  assert.equal(earnings.earlyLeaveMinutes, 90)
  assert.equal(earnings.earnedAmount, 812.5)
})
