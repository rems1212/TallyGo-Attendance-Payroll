import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const migrationUrl = new URL('../supabase/migrations/202612250003_super_admin_payment_statements.sql', import.meta.url)
const statementsUrl = new URL('../src/features/auth/SuperAdminPaymentStatements.jsx', import.meta.url)
const dashboardUrl = new URL('../src/features/auth/SuperAdminDashboard.jsx', import.meta.url)
const billingUrl = new URL('../src/features/auth/SuperAdminBilling.jsx', import.meta.url)

test('payment statement RPC protects history and quote data with Super Admin AAL2', async () => {
  const migration = await readFile(migrationUrl, 'utf8')
  const statementStart = migration.indexOf('create or replace function public.get_super_admin_payment_statement')
  const statementEnd = migration.indexOf('revoke all on function public.get_super_admin_payment_statement', statementStart)
  const statementFunction = migration.slice(statementStart, statementEnd)
  const queueStart = migration.indexOf('create function public.list_super_admin_payment_queue')
  const queueEnd = migration.indexOf('revoke all on function public.list_super_admin_payment_queue', queueStart)
  const queueFunction = migration.slice(queueStart, queueEnd)

  assert.notEqual(statementStart, -1)
  assert.match(statementFunction, /perform public\.billing_require_super_admin\(\)/)
  assert.match(statementFunction, /payment\.payment_date >= p_from_date/)
  assert.match(statementFunction, /payment\.payment_date <= p_to_date/)
  assert.match(statementFunction, /sum\(payment\.quoted_amount\) filter \(where payment\.status = 'approved'\)/)
  assert.match(statementFunction, /sum\(payment\.quoted_amount\) filter \(where payment\.status = 'pending'\)/)
  assert.match(statementFunction, /'missed_period_amount', catchup_amount/)
  assert.match(statementFunction, /'estimated_total', term_price\.quoted_amount \+ catchup_amount/)
  assert.match(statementFunction, /'valid_until', valid_until/)
  assert.match(statementFunction, /'generated_at', v_now/)
  assert.match(statementFunction, /'coverage_end', approval\.metadata ->> 'current_period_end'/)
  assert.doesNotMatch(statementFunction, /'proof_url'/)
  assert.match(migration, /grant execute on function public\.get_super_admin_payment_statement\(uuid, date, date\) to authenticated/)
  assert.match(queueFunction, /payment\.term_amount/)
  assert.match(queueFunction, /payment\.catchup_amount/)
  assert.match(queueFunction, /payment\.overdue_days/)
  assert.match(queueFunction, /payment\.valid_until_preview/)
})

test('Super Admin can search organisations, filter statement dates, and download complete payment PDFs', async () => {
  const [statements, dashboard] = await Promise.all([
    readFile(statementsUrl, 'utf8'),
    readFile(dashboardUrl, 'utf8'),
  ])

  assert.match(dashboard, /label: 'Payment statements'/)
  assert.match(dashboard, /<SuperAdminPaymentStatements/)
  assert.match(statements, /Search by business name or plan/)
  assert.match(statements, /label="From payment date"/)
  assert.match(statements, /label="To payment date"/)
  assert.match(statements, /get_super_admin_payment_statement/)
  assert.match(statements, /This is an estimate, not an invoice/)
  assert.match(statements, /UTR \/ transaction reference/)
  assert.match(statements, /Approved coverage:/)
  assert.match(statements, /pdf\.save\(/)
  assert.match(statements, /Download payment statement/)
  assert.match(statements, /organisations/i)
})

test('Super Admin review queue shows server-priced gap, overdue days, and validity preview', async () => {
  const billing = await readFile(billingUrl, 'utf8')
  assert.match(billing, /Plan \{formatCurrency\(payment\.term_amount\)\} \+ missed-period/)
  assert.match(billing, /overdue days/)
  assert.match(billing, /Estimated valid until/)
  assert.match(billing, /Missed-period charge:/)
  assert.match(billing, /Total submitted:/)
})
