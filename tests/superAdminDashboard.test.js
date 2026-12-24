import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  filterSuperAdminAuditEntries,
  filterWorkspaces,
  getWorkspaceMetricRows,
  getWorkspaceMetrics,
} from '../src/utils/superAdminDashboard.js'

const now = new Date('2026-12-23T12:00:00.000Z')
const shops = [
  { id: 'one', shop_name: 'North Tailors', business_type: 'tailor', owner_id: 'owner-a', plan_status: 'active', worker_count: 4, created_at: '2026-12-22T12:00:00.000Z' },
  { id: 'two', shop_name: 'City Foods', business_type: 'grocery', owner_id: 'owner-b', plan_status: 'trial', worker_count: 2, created_at: '2026-12-01T12:00:00.000Z' },
  { id: 'three', shop_name: 'Old Store', business_type: 'retail', owner_id: 'owner-c', plan_status: 'suspended', worker_count: 1, created_at: '2026-12-23T13:00:00.000Z' },
]

test('workspace metrics count plans, workers, and only signups within the past week', () => {
  assert.deepEqual(getWorkspaceMetrics(shops, now), {
    total: 3,
    active: 1,
    trial: 1,
    suspended: 1,
    workers: 7,
    newThisWeek: 1,
  })
})

test('workspace search and plan filter compose without exposing other records', () => {
  assert.deepEqual(
    filterWorkspaces(shops, 'city', 'trial').map((shop) => shop.id),
    ['two'],
  )
  assert.deepEqual(
    filterWorkspaces(shops, 'owner-c', 'active').map((shop) => shop.id),
    [],
  )
})

test('overview metric details return matching workspace-level rows', () => {
  assert.deepEqual(getWorkspaceMetricRows(shops, 'active', now).map((shop) => shop.id), ['one'])
  assert.deepEqual(getWorkspaceMetricRows(shops, 'workers', now).map((shop) => shop.id), ['one', 'two', 'three'])
  assert.deepEqual(getWorkspaceMetricRows(shops, 'newThisWeek', now).map((shop) => shop.id), ['one'])
  assert.deepEqual(getWorkspaceMetricRows(shops, 'workspaces', now).map((shop) => shop.id), ['one', 'two', 'three'])
})

test('platform audit search and change filters compose across status and trial events', () => {
  const entries = [
    { shop_name: 'North Tailors', actor_user_id: 'admin-a', details: { old_status: 'trial', new_status: 'suspended' } },
    { shop_name: 'City Foods', actor_user_id: 'admin-b', details: { old_trial_ends_at: '2026-12-20', new_trial_ends_at: '2026-12-30' } },
  ]

  assert.deepEqual(filterSuperAdminAuditEntries(entries, '', 'status'), [entries[0]])
  assert.deepEqual(filterSuperAdminAuditEntries(entries, 'admin-b', 'trial'), [entries[1]])
  assert.deepEqual(filterSuperAdminAuditEntries(entries, 'north', 'all'), [entries[0]])
  assert.deepEqual(filterSuperAdminAuditEntries(entries, 'missing', 'all'), [])
})

test('workspace audit migration records changes and limits access to AAL2 Super Admins', () => {
  const migration = fs.readFileSync(
    path.join(process.cwd(), 'supabase/migrations/202612230001_super_admin_audit_log.sql'),
    'utf8',
  )

  assert.match(migration, /create table if not exists public\.super_admin_audit_log/)
  assert.match(migration, /insert into public\.super_admin_audit_log/)
  assert.match(migration, /auth\.jwt\(\) ->> 'aal'.*aal2/s)
  assert.match(migration, /create or replace function public\.list_super_admin_audit/)
  assert.match(migration, /revoke all privileges on table public\.super_admin_audit_log from public, anon, authenticated/)
})
