# TallyGo — Attendance & Payroll

React PWA foundation for Smart Staff Attendance, 50m geofence selfie check-in, holiday bypass, advances, and payroll.

## Stack

- React 19 + Vite 7
- Tailwind CSS
- Supabase PostgreSQL, Auth, RLS, and Storage
- vite-plugin-pwa
- XLSX export
- Browser MediaDevices, Geolocation, Canvas compression, and localStorage offline queue

## Setup

1. Copy `.env.example` to `.env`.
2. Create a Supabase project.
3. Apply migrations in `supabase/migrations/` in filename order.
4. Create an owner account through Supabase Auth.
5. Configure the environment variables and run `npm install`.
6. Start locally with `npm run dev`.

## Supabase Migrations

- `202612150001_initial_schema.sql`: shops, workers, attendance, advances, and holidays.
- `202612150002_rls.sql`: strict shop-owner isolation and worker PIN verification.
- `202612150003_selfie_cleanup.sql`: private selfie bucket and 45-day cleanup function.

For worker PIN creation, insert `crypt(pin, gen_salt('bf'))` as `pin_hash`. The worker verification RPC should remain the only worker login path.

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
npm run dev
```

For camera and geolocation testing, use HTTPS or `localhost`.

## Sequential Build Gates

1. Phase 1: setup, schema, RLS, owner auth, worker login.
2. Phase 2: shop setup, mobile GPS, worker salary preview, selfie geofence.
3. Phase 3: holidays, dashboard bypass, advances, payroll, WhatsApp, and exports.
4. Phase 4: hidden Super Admin, 30–45 day cleanup, production QA, and go-live.

## Phase 1 Gate

Before starting Phase 2, verify all items live:

1. Email signup creates exactly one shop for the owner.
2. Email confirmation signup creates the shop after the owner confirms and logs in.
3. Owner login loads the correct shop name and protected `/owner/dashboard`.
4. Logout clears the owner session and redirects to `/owner/login`.
5. Owner A cannot read or update Owner B's shops or related tables.
6. Worker mobile/PIN RPC logs in only an active worker with the correct PIN.
7. Invalid mobile/PIN returns no worker record.
8. Worker logout clears `sessionStorage` and requires login again.
9. Entry screen exposes no public Super Admin link.
10. No browser console or Supabase RLS errors occur.

Example test worker provision:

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
