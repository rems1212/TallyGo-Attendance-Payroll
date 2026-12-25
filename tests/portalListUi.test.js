import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const sourceUrl = (file) => new URL(`../src/${file}`, import.meta.url)

test('Super Admin filters use the shared custom dropdown and leave one desktop sidebar toggle', async () => {
  const [dashboard, billing, selectField] = await Promise.all([
    readFile(sourceUrl('features/auth/SuperAdminDashboard.jsx'), 'utf8'),
    readFile(sourceUrl('features/auth/SuperAdminBilling.jsx'), 'utf8'),
    readFile(sourceUrl('components/ui/SelectField.jsx'), 'utf8'),
  ])
  assert.doesNotMatch(dashboard, /<select\b/i)
  assert.doesNotMatch(billing, /<select\b/i)
  assert.match(dashboard, /<SelectField id="workspace-status"/)
  assert.match(dashboard, /aria-label="Filter audit history"/)
  assert.match(billing, /aria-label="Filter workspaces"/)
  assert.match(billing, /aria-label="Filter billing audit"/)
  assert.match(selectField, /role="listbox"/)
  assert.match(selectField, /role="option"/)
  assert.equal((dashboard.match(/setSidebarCollapsed\(\(value\) => !value\)/g) || []).length, 1)
  assert.match(dashboard, /btn-secondary h-9 min-h-9/)
  assert.match(dashboard, /sm:grid-cols-\[minmax\(0,1fr\)_auto_auto\] sm:items-end/)
})

test('long owner, Super Admin, and worker-facing lists are paginated', async () => {
  const [ownerBilling, ownerDashboard, adminBilling, statements, workerDashboard] = await Promise.all([
    readFile(sourceUrl('features/auth/OwnerBilling.jsx'), 'utf8'),
    readFile(sourceUrl('features/auth/OwnerDashboard.jsx'), 'utf8'),
    readFile(sourceUrl('features/auth/SuperAdminBilling.jsx'), 'utf8'),
    readFile(sourceUrl('features/auth/SuperAdminPaymentStatements.jsx'), 'utf8'),
    readFile(sourceUrl('features/auth/WorkerDashboard.jsx'), 'utf8'),
  ])

  assert.match(ownerBilling, /submissions\.slice\(\(page - 1\) \* paymentHistoryPageSize/)
  assert.match(ownerBilling, /label="payment records"/)
  assert.match(ownerDashboard, /ListPagination page=\{workerPage\}/)
  assert.match(ownerDashboard, /paginateItems\(dashboardPopupRows, dashboardPopupPage, listPageSize\)/)
  assert.match(adminBilling, /pagedDeletionJobs\.map/)
  assert.match(adminBilling, /label="deletion jobs"/)
  assert.match(statements, /pagedOrganizations\.map/)
  assert.match(statements, /label="organisations"/)
  assert.match(statements, /pagedPayments\.map/)
  assert.match(statements, /label="payments"/)
  assert.match(statements, /document\.body\.style\.overflow = 'hidden'/)
  assert.match(statements, /overscroll-contain/)
  assert.doesNotMatch(statements, /max-h-56 overflow-y-auto/)
  assert.match(workerDashboard, /ListPagination page=\{attendancePage\}/)
  assert.match(workerDashboard, /ListPagination page=\{page\} pageSize=\{8\}/)
})
