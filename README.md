# Dominal Cloud POS · Multi-Tenant Restaurant SaaS (`resto.dominal.in`)

A multi-tenant Restaurant POS, Table Management, Captain Waiter PWA, and Live Kitchen Display System (KDS) by **Dominal Technology (`dominal.in`)**, built with **Next.js 16 (App Router)**, **TypeScript**, **Tailwind CSS**, **Electron**, and **Supabase (PostgreSQL + RLS + Auth + Realtime)**.

## Architecture (`resto.dominal.in`)

- **Cloud Control & Waiter/KDS PWA (`https://resto.dominal.in`)**
  - Installable Waiter (`/waiter`) and Kitchen KDS (`/kds`) Progressive Web App on Android, iOS Safari, and tablets (`manifest.webmanifest` + `/sw.js`)
  - Automatic role routing at `/login` (`admin`, `owner`, `manager`, `cashier`, `waiter`, `kitchen`)
- **Two Separate Windows Installers (`desktop/build-installers.mjs`)**
  1. `Dominal-Admin-Setup-1.0.0.exe` — Developer SaaS Admin console (`/admin`)
  2. `Dominal-POS-Setup-1.0.0.exe` & `Dominal-POS-Portable-1.0.0.exe` — Client POS terminal bound per computer in Supabase (`pos_terminals`), restricted from `/admin` & `/setup`, with **06:00 AM IST subscription closing lock** and **Ed25519 / Master Key offline unlock** (`expired.html`)

## SaaS Plans

1. **Plan 1 (`pos_only` — Only POS)**
   - High-speed 3-pane POS counter billing (`/pos`) with keyboard shortcuts (`F2`, `F4`, `F8`, `F9`)
   - Table floor plan (`/tables`), menu & floor setup (`/menu`), live orders (`/orders`), thermal printing, GST reports (`/reports`), and staff PIN switching
   - Waiter Panel and KDS locked at both UI and PostgreSQL RLS levels
2. **Plan 2 (`pos_waiter_kds` — POS + Waiter Panel + KDS)**
   - Everything in Plan 1 + Captain Waiter PWA (`/waiter`) + Live Station KDS (`/kds`)

## Supabase SQL Migrations

All database migrations are maintained in `supabase/migrations/`:

1. `20261208064131_init_extensions_and_enums.sql`
2. `20261211041500_saas_tenants_and_staff.sql`
3. `20261211041945_pos_catalog_and_tables.sql`
4. `20261211042121_orders_kots_and_payments.sql`
5. `20261211042145_rls_grants_and_realtime.sql`
6. `20261211042217_rpc_atomic_pos_operations.sql`
7. `20261211045259_perf_composite_fk_indexes_and_policy_split.sql`
8. `20261218114147_desktop_pos_terminals.sql`

## Deployment (`https://resto.dominal.in` on Cloudflare Workers)

This app is configured for **Cloudflare Workers** via **`vinext`** ([`cloudflare.config.ts`](cloudflare.config.ts), [`vite.config.ts`](vite.config.ts), [`postcss.config.mjs`](postcss.config.mjs)) while keeping standard Next.js scripts intact:

1. Configure all 7 environment variables/secrets from `.env.example` in Cloudflare Worker **Variables and Secrets** (or locally in `.dev.vars` / `.env.local` for testing):
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   - `SUPABASE_SECRET_KEY`
   - `PLATFORM_ADMIN_BOOTSTRAP_SECRET`
   - `DOMINAL_LICENSE_PRIVATE_KEY`
   - `DOMINAL_LICENSE_PUBLIC_KEY`
   - `DOMINAL_OFFLINE_MASTER_KEY`
2. Build or preview the Cloudflare Worker locally:
   ```powershell
   npm install
   npm run build:vinext
   npm run start:vinext -- --port 3002
   ```
3. Deploy to Cloudflare Workers (binds **`resto.dominal.in`** & `VINEXT_KV_CACHE` via `cloudflare.config.ts`):
   ```powershell
   npx cf auth login
   npm run deploy:vinext
   ```
4. In Supabase Dashboard (**Authentication -> URL Configuration**), set **Site URL** to `https://resto.dominal.in` and add `https://resto.dominal.in/**` to Redirect URLs.
5. Build Windows installers pointing to `https://resto.dominal.in`:
   ```powershell
   cd desktop
   npm install
   node build-installers.mjs --server=https://resto.dominal.in
   ```
