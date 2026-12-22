import test from 'node:test'
import assert from 'node:assert/strict'
import { getAuthRedirectUrl } from '../src/utils/authRedirect.js'

test('auth emails from localhost redirect to the public app instead of the device-local server', () => {
  assert.equal(
    getAuthRedirectUrl({
      origin: 'http://localhost:5173',
      baseUrl: '/',
      hostname: 'localhost',
    }),
    'https://rems1212.github.io/TallyGo-Attendance-Payroll/',
  )
})

test('auth emails from a private LAN host also use the public app URL', () => {
  assert.equal(
    getAuthRedirectUrl({
      origin: 'http://192.168.1.20:5173',
      baseUrl: '/',
      hostname: '192.168.1.20',
    }),
    'https://rems1212.github.io/TallyGo-Attendance-Payroll/',
  )
})

test('deployed auth emails use the current app base URL', () => {
  assert.equal(
    getAuthRedirectUrl({
      origin: 'https://rems1212.github.io',
      baseUrl: '/TallyGo-Attendance-Payroll/',
      hostname: 'rems1212.github.io',
    }),
    'https://rems1212.github.io/TallyGo-Attendance-Payroll/',
  )
})

test('a configured public auth URL overrides the defaults', () => {
  assert.equal(
    getAuthRedirectUrl({
      origin: 'http://localhost:5173',
      baseUrl: '/',
      hostname: 'localhost',
      configuredUrl: 'https://tallygo.example.com/',
    }),
    'https://tallygo.example.com/',
  )
})
