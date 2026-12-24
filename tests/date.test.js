import assert from 'node:assert/strict'
import test from 'node:test'
import { formatAttendanceTime } from '../src/utils/date.js'

test('attendance times show the local date when a clock-out crosses midnight', () => {
  const sameDay = formatAttendanceTime('2026-12-19T04:30:00.000Z', '2026-12-19')
  const overnight = formatAttendanceTime('2026-12-20T04:30:00.000Z', '2026-12-19')

  assert.match(sameDay, /10:00/)
  assert.doesNotMatch(sameDay, /20 Dec 2026/)
  assert.match(overnight, /10:00/)
  assert.match(overnight, /20 Dec 2026/)
})

test('attendance time formatting handles missing and invalid timestamps', () => {
  assert.equal(formatAttendanceTime(null, '2026-12-19'), '—')
  assert.equal(formatAttendanceTime('not-a-date', '2026-12-19'), '—')
})
