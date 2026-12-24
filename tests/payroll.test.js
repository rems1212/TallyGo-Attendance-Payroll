import test from 'node:test'
import assert from 'node:assert/strict'
import {
  calculateAttendanceEarnings,
  calculateLateMinutes,
  calculateWorkerSalaryLedger,
  calculateOvertimeMinutes,
  calculatePerMinuteRate,
  calculateWorkedMinutes,
  formatDuration,
  getShiftDurationHours,
  hasShiftHoursMismatch,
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

test('shift duration handles overnight schedules and flags payroll-hour mismatches', () => {
  assert.equal(getShiftDurationHours('09:00', '17:00'), 8)
  assert.equal(getShiftDurationHours('22:00', '06:00'), 8)
  assert.equal(getShiftDurationHours('10:00', '07:00'), 21)
  assert.equal(getShiftDurationHours('invalid', '07:00'), null)
  assert.equal(hasShiftHoursMismatch('10:00', '07:00', 8), true)
  assert.equal(hasShiftHoursMismatch('09:00', '17:00', 8), false)
  assert.equal(hasShiftHoursMismatch('09:00', '17:00', ''), false)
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

test('a present attendance record with no clock-out does not look like an early leave', () => {
  const earnings = calculateAttendanceEarnings({
    monthlySalary: 30000,
    salaryBasis: 'fixed30',
    year: 2026,
    month: 3,
    shiftHours: 8,
    checkInTime: '2026-03-10T03:30:00.000Z',
    checkOutTime: null,
    attDate: '2026-03-10',
    shiftStart: '09:00',
    shiftEnd: '18:00',
  })

  assert.equal(earnings.workedMinutes, 0)
  assert.equal(earnings.earlyLeaveMinutes, 0)
  assert.equal(earnings.earnedAmount, 1000)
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

test('salary ledger carries unpaid balance forward and deducts payouts by actual payout date', () => {
  const worker = { id: 'worker-1', monthly_salary: 30000, piece_rate: 10 }
  const ledger = calculateWorkerSalaryLedger({
    worker,
    salaryBasis: 'fixed30',
    shiftStart: '09:00',
    shiftEnd: '18:00',
    shiftHours: 8,
    year: 2026,
    month: 2,
    attendanceRecords: [
      {
        worker_id: worker.id,
        att_date: '2026-01-10',
        status: 'present',
        earned_amount: 1000,
        pieces_done: 2,
        overtime_minutes: 30,
        overtime_amt: 50,
      },
      {
        worker_id: worker.id,
        att_date: '2026-02-03',
        status: 'present',
        check_in_time: '2026-02-03T03:30:00.000Z',
        check_out_time: '2026-02-03T07:30:00.000Z',
        worked_minutes: 240,
        early_leave_minutes: 360,
        earned_amount: 500,
      },
      {
        worker_id: worker.id,
        att_date: '2026-02-04',
        status: 'present',
        earned_amount: 1000,
        auto_clock_out: true,
        overtime_minutes: 180,
        overtime_amt: 375,
      },
    ],
    advances: [
      { worker_id: worker.id, adv_date: '2026-01-15', amount: 300 },
      { worker_id: worker.id, adv_date: '2026-02-10', amount: 100 },
    ],
    payouts: [
      { worker_id: worker.id, payout_date: '2026-01-20', amount: 500, period_start: '2026-01-01', period_end: '2026-01-01' },
      { worker_id: worker.id, payout_date: '2026-02-15', amount: 500, period_start: '2026-01-01', period_end: '2026-02-01' },
    ],
    holidays: [
      { holiday_date: '2026-01-26', is_paid_holiday: true },
    ],
  })

  assert.equal(ledger.carryForward, 1270)
  assert.equal(ledger.presentDays, 2)
  assert.equal(ledger.paidHolidays, 0)
  assert.equal(ledger.halfDays, 1)
  assert.equal(ledger.earlyGoingCount, 1)
  assert.equal(ledger.earlyGoingImpact, 500)
  assert.equal(ledger.overtimeAmount, 0)
  assert.equal(ledger.advances, 100)
  assert.equal(ledger.salaryPaid, 500)
  assert.equal(ledger.totalSalaryPaid, 1000)
  assert.equal(ledger.currentBalance, 2170)
})

test('salary ledger does not count future attendance, holidays, advances, or payouts early', () => {
  const worker = { id: 'worker-2', monthly_salary: 30000, created_at: '2026-01-01' }
  const ledger = calculateWorkerSalaryLedger({
    worker,
    salaryBasis: 'fixed30',
    shiftStart: '09:00',
    shiftEnd: '18:00',
    shiftHours: 8,
    year: 2026,
    month: 2,
    asOfDate: '2026-02-10',
    attendanceRecords: [
      { worker_id: worker.id, att_date: '2026-01-10', status: 'present', earned_amount: 1000 },
      { worker_id: worker.id, att_date: '2026-02-20', status: 'present', earned_amount: 1000 },
    ],
    advances: [{ worker_id: worker.id, adv_date: '2026-02-20', amount: 100 }],
    payouts: [{ worker_id: worker.id, payout_date: '2026-02-20', amount: 500 }],
    holidays: [{ holiday_date: '2026-02-20', is_paid_holiday: true }],
  })

  assert.equal(ledger.carryForward, 1000)
  assert.equal(ledger.presentDays, 0)
  assert.equal(ledger.paidHolidays, 0)
  assert.equal(ledger.advances, 0)
  assert.equal(ledger.salaryPaid, 0)
  assert.equal(ledger.currentBalance, 1000)
})
