# TallyGo — Attendance & Payroll

React PWA for owner and worker authentication, shop setup, geofenced attendance, worker history, holidays, separate advances and salary payouts, and payroll.

## Stack

- React 19 + Vite 7
- Tailwind CSS
- Supabase PostgreSQL, Auth, RLS, and Storage
- vite-plugin-pwa
- CSV payroll export
- Browser MediaDevices, Geolocation, Canvas compression, and localStorage offline queue

## Setup

1. Create a Supabase project.
2. Copy `.env.example` to `.env`.
3. Set `VITE_SUPABASE_URL` to the project API URL (`https://<project-ref>.supabase.co`) and `VITE_SUPABASE_ANON_KEY` to that project's anon/publishable key.
4. Never put a service-role or secret key in a `VITE_` variable.
5. Apply only migrations that have not already been applied. Do not rerun the initial schema migration against an existing database.
6. Deploy the `worker-auth` Edge Function and configure its server-side secret as described below.
7. Run `npm install`, then start with `npm run dev`.

## GitHub Pages

The repository deploys through `.github/workflows/deploy-pages.yml`. Set the repository's Pages source to **GitHub Actions** and add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as Actions secrets. Pushes to `main` build the app in `github-pages` mode and publish `dist`; routes use hash URLs so refreshing a nested route works on GitHub Pages. Never add Supabase service-role or secret keys to Actions secrets used by the frontend.

For owner email confirmation and password recovery, set the Supabase Auth Site URL to `https://rems1212.github.io/TallyGo-Attendance-Payroll/` and add that same URL to the allowed Redirect URLs without removing existing development or production entries. Auth emails from a local `localhost` development session redirect to the public GitHub Pages URL instead of sending an unreachable localhost link to a phone. Emails sent from a deployed app use that deployment's base URL. If using a different public deployment domain, set `VITE_AUTH_REDIRECT_URL` to its HTTPS base URL in the app environment and add that URL to Supabase's allowed Redirect URLs.

Owner/Manager and Super Admin login pages link to the in-app `#/reset-password` flow. Recovery requires a registered authenticator TOTP or single-use backup code; the reset token and password update are handled server-side. Super Admin recovery is allowlist-checked and its factor settings are available only in the authenticated, MFA-protected Master Control dashboard. Owners can configure recovery factors from Owner Profile. SMS and WhatsApp recovery are disabled; only authenticator TOTP and backup codes are accepted.

## Supabase Migrations

- `202612150001_initial_schema.sql`: initial shops, workers, attendance, advances, and holidays schema.
- `202612150002_rls.sql`: legacy policies and public worker PIN RPC; do not treat these as the final security setup.
- `202612150003_selfie_cleanup.sql`: private selfie bucket and cleanup function; its broad policies are replaced by the Phase 1 security migration.
- `202612150004_phase1_hardening.sql`: legacy worker PIN RPC hardening.
- `202612160001_phase1_security_and_auth.sql`: corrective Phase 1 migration for least-privilege grants, owner-scoped RLS, shop provisioning, private worker sessions/rate limits, admin allowlisting, and preservation of history on deletion.
- `202612160002_phase2_3_4_operational.sql`: owner worker management, payroll access, paid Sundays and national holidays, Super Admin shop management, and scheduled selfie cleanup.
- `202612170001_owner_workspace_features.sql`: shift/late/overtime settings, worker clock-out fields, owner-scoped QR code storage, attendance delete access, and tenant-scoped owner access to attendance selfies.
- `202612170002_clock_out_earnings_auto.sql`: checkout location and worked/earned fields, race-safe server clock-out, and automatic missed clock-out after shift-end + 180 minutes.
- `202612170003_salary_payout_ledger.sql`: owner-scoped salary payout records, covered period, actual payout date, payment mode, and payout history access.
- `202612220001_secure_account_recovery.sql`: owner and controlled Super Admin recovery profiles, hashed backup codes, short-lived challenges/reset tokens, rate-limit attempts, and audit records.
- `202612230001_super_admin_audit_log.sql`: AAL2-protected Super Admin audit history for workspace status and trial changes.
- `202612230002_assisted_billing_lifecycle.sql`: assisted UTR billing, server-controlled subscription status, founding offers, approval controls, and billing audit history.
- `202612240001_selectable_billing_plans.sql`: supports approved plan selection when owners submit payment proof.
- `202612240002_billing_terms_and_server_pricing.sql`: fixed server-side Founding/Standard price lookup for 1, 6, and 12 months; records term/cohort/discount on UTR submissions and applies approved term extensions.
- `202612260001_per_plan_founding_offer_enforcement.sql`: backfills and enforces a concurrency-safe Founding allocation cap of 10 organizations per plan, with plan-specific availability and Standard pricing after a plan sells out.

After applying the per-plan Founding migration, run `supabase/tests/billing_term_price_checks.sql` in the Supabase SQL Editor to verify all 18 fixed prices, client access restrictions, per-plan allocation state, and payment/approval RPC contracts.

Apply only migrations that are not already present in the target database, in version order. The Phase 1 corrective migration must succeed before the operational migration. Review both corrective migrations against the target catalog before applying them; neither reruns the initial schema migration.
If PostgREST still returns a missing-relation/function response after applying it, verify that `public` is included in the project's **API → Exposed schemas** setting and that the schema cache has reloaded.

The owner workspace supports manual attendance changes, monthly worker calendars/payroll, QR management, and owner profile updates. Worker clock-out requires an online photo/location check but is allowed from any location; the coordinates are retained for the attendance record without a geofence distance check. Early clock-outs earn the exact completed worked minutes at the unrounded per-minute rate. Durations display as hours and remaining minutes. Overtime is calculated server-side from shift end: it starts only after the configured grace period is exceeded, then includes all extra minutes from shift end (including the grace minutes). If a worker has not clocked out by 180 minutes after shift end, a scheduled server task closes the shift at that cutoff, records zero overtime, and marks it as “Auto Clock-Out • Missed.” Payroll uses the unrounded per-minute rate and rounds final amounts to paise.

Advances remain short-term worker loans; salary payments are recorded separately in the Salary Payouts history. Payout covered months are descriptive, while the actual payout date determines when the running balance is reduced, so a multi-month settlement is deducted only once. Unpaid earnings carry forward into later payroll periods. Half-day is a reporting category for a present shift with at least one minute worked and no more than half of the configured shift; it does not replace the exact minute-based early-leave earnings already stored for the attendance record. Salary and ledger PDFs include attendance/overtime, itemized advances and payouts, cumulative totals, last payout, and the current outstanding balance. Owners can download/share the PDF and open the worker's direct WhatsApp chat with a concise balance summary.

### Worker Edge Function

Deploy with the Supabase CLI:

```powershell
supabase functions deploy worker-auth
```

Generate a random HMAC secret locally with PowerShell:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Set that value as `WORKER_LOGIN_HMAC_SECRET` in Supabase Edge Function secrets. Do not put it in `VITE_` variables or commit it. Supabase supplies `SUPABASE_SERVICE_ROLE_KEY` to the Edge Function environment; it must never be copied into frontend configuration.

Workers authenticate through this server-side function. It verifies PIN hashes, rejects ambiguous mobile/PIN matches across shops, applies attempt limits, and issues a revocable 12-hour opaque session token. The frontend stores only that token in `sessionStorage` and asks the server to verify it on protected-route entry.

The function validates shop access, applies the horizontal 50-meter geofence to clock-in, stores compressed clock-in/clock-out selfies in the private bucket, and writes attendance using the service role. Browser clients cannot upload or delete selfie objects; owners can read only their own shop's photos through short-lived signed URLs. The shop owner can seed Sundays and Indian national holidays; state and local holidays can be added from the Holidays panel. Offline check-ins are queued per worker and synced after connectivity returns. Clock-out requires an online photo/location check and uses an atomic cutoff check so an upload that finishes after the automatic cutoff cannot create normal overtime.

The worker portal provides Today, monthly calendar/attendance, money and payout history, and read-only profile/shift rules. Dashboard sessions request complete, paginated history through the authenticated `worker-auth` function; the function scopes every query to the worker identified by the revocable session, including salary payouts, and does not expose the service-role key or grant workers direct table access. Worker balances use the same cumulative ledger calculation as the owner workspace. Workers can download their own period PDF, but attendance edits/deletes and salary or rate changes remain owner-only.

The operational migration schedules `delete_expired_selfies()` daily when `pg_cron` is available. The cleanup removes only Storage objects older than 45 days; attendance rows remain intact.

### Secure Account Recovery Edge Function

Apply `202612220001_secure_account_recovery.sql`, then deploy the `account-recovery` Edge Function:

```powershell
supabase functions deploy account-recovery
```

Generate two different secrets locally (keep the output private):

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Use one generated value for `ACCOUNT_RECOVERY_HMAC_SECRET`. Generate a separate value for `ACCOUNT_RECOVERY_TOTP_ENCRYPTION_KEY`. Set both as server-only Edge Function secrets in Supabase Dashboard or with the Supabase CLI:

```powershell
supabase secrets set ACCOUNT_RECOVERY_HMAC_SECRET="<first-random-value>"
supabase secrets set ACCOUNT_RECOVERY_TOTP_ENCRYPTION_KEY="<second-random-value>"
```

Never add recovery secrets or service-role keys to `VITE_` variables. The Edge Function verifies factors, enforces database-backed IP/account rate limits, consumes reset tokens atomically, updates passwords via the Admin API, and revokes Auth sessions server-side. TOTP and backup-code use are protected against replay; backup codes are hashed at rest and shown only once.

### Super Admin Provisioning

There is no public Super Admin signup. Create an Auth user through the trusted Supabase dashboard, then explicitly allowlist that user from the SQL Editor:

```sql
insert into public.super_admins (user_id)
values ('<auth-user-uuid>')
on conflict (user_id) do nothing;
```

The database `is_super_admin()` check is required for the protected route. Do not share the user's password or any secret key.

## Folder Map

```text
src/
  components/
    brand/
    ui/
  features/
    auth/
    shop/
    workers/
    camera/
    attendance/
    payroll/
    super-admin/
  hooks/
  lib/
  routes/
  utils/
public/
supabase/
  migrations/
  functions/
```

## Build and Verify

```powershell
npm run check
npm test
npm run dev
```

For camera and geolocation testing, use HTTPS or `localhost`.

## Sequential Build Gates

1. Phase 1: setup, schema, RLS, owner auth, secure worker login, Super Admin authorization.
2. Phase 2: shop setup, mobile GPS, worker salary preview, selfie geofence.
3. Phase 3: holidays, dashboard bypass, advances, payroll, WhatsApp, and exports.
4. Phase 4: 30–45 day cleanup, production QA, and go-live.

## Phase 1 Gate

Before starting Phase 2, verify all items in a non-production Supabase project:

1. Email signup and confirmation create exactly one owner shop, including recovery if the first shop creation failed.
2. Owner login, logout, session restoration, and the protected owner route work.
3. Owner A and Owner B cannot read or change each other's shop-related data through direct API calls.
4. A valid active worker can sign in; invalid credentials, inactive workers, duplicate cross-shop matches, and rate-limited attempts are rejected.
5. Worker sessions restore only after server validation, expire after 12 hours, and are revoked on logout.
6. Only explicitly allowlisted Auth users can sign in to the protected Super Admin route.
7. Anonymous clients cannot access tenant tables, PIN hashes, worker sessions, login-attempt records, or the admin allowlist.
8. No browser console or Supabase RLS errors occur.

Provision test owners, workers, and admin accounts only in a dedicated non-production project. Hash any test PIN in SQL; never store or send plaintext PINs to the frontend:

```sql
insert into public.workers (
  shop_id,
  name,
  mobile,
  pin_hash,
  is_active
) values (
  '<shop-uuid>',
  'Test Worker',
  '9876543210',
  crypt('1234', gen_salt('bf')),
  true
);
```

After applying the corrective migration in that non-production project, run `supabase/tests/phase1_catalog_checks.sql` in the SQL Editor. It checks RLS flags, least-privilege grants, PIN-hash secrecy, history-preserving foreign keys, private auth tables, and required policy/function presence. It does not replace the two-owner direct-API test or the live login/logout flows; those must be exercised with dedicated test accounts.
