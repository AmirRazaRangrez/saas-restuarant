-- Migration 10: Hybrid Plan 2 Temporary Waiter Relay & Catalog Snapshot
-- Waiter orders stay in waiter_relay_orders ONLY while open/unsettled,
-- and are deleted immediately when the final bill settles on the restaurant PC.

create table if not exists public.waiter_catalog_snapshots (
  restaurant_id bigint primary key references public.restaurants(id) on delete cascade,
  restaurant_code text not null,
  products jsonb not null default '[]'::jsonb,
  tables jsonb not null default '[]'::jsonb,
  sections jsonb not null default '[]'::jsonb,
  table_sections jsonb not null default '{}'::jsonb,
  waiters jsonb not null default '[]'::jsonb,
  settings jsonb not null default '{}'::jsonb,
  active_tables jsonb not null default '[]'::jsonb,
  synced_by_device_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_waiter_catalog_snapshots_updated_at on public.waiter_catalog_snapshots;
create trigger trg_waiter_catalog_snapshots_updated_at
  before update on public.waiter_catalog_snapshots
  for each row execute function public.set_updated_at();

create table if not exists public.waiter_relay_orders (
  id uuid primary key default gen_random_uuid(),
  restaurant_id bigint not null references public.restaurants(id) on delete cascade,
  local_order_ref text,
  action_type text not null default 'new_order'
    check (action_type in ('new_order', 'append_items', 'move_table')),
  token_number text,
  table_number text not null,
  section text,
  order_type text not null default 'dine-in'
    check (order_type in ('dine-in', 'parcel')),
  waiter_name text not null,
  waiter_mobile text,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'rejected')),
  parent_relay_id uuid references public.waiter_relay_orders(id) on delete set null,
  move_info jsonb,
  items jsonb not null default '[]'::jsonb,
  total_amount numeric(10,2) not null default 0.00,
  order_date text not null,
  rejection_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists waiter_relay_orders_rest_status_created_idx
  on public.waiter_relay_orders (restaurant_id, status, created_at desc);

create index if not exists waiter_relay_orders_rest_local_ref_idx
  on public.waiter_relay_orders (restaurant_id, local_order_ref)
  where local_order_ref is not null;

drop trigger if exists trg_waiter_relay_orders_updated_at on public.waiter_relay_orders;
create trigger trg_waiter_relay_orders_updated_at
  before update on public.waiter_relay_orders
  for each row execute function public.set_updated_at();

alter table public.waiter_catalog_snapshots enable row level security;
alter table public.waiter_relay_orders enable row level security;

revoke all on table public.waiter_catalog_snapshots from anon, authenticated, public;
revoke all on table public.waiter_relay_orders from anon, authenticated, public;

grant all on table public.waiter_catalog_snapshots to service_role;
grant all on table public.waiter_relay_orders to service_role;
