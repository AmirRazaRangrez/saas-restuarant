-- Migration 8: Registered Desktop POS Terminals (.exe hardware binding & remote revocation)

create table if not exists public.pos_terminals (
  id bigint generated always as identity primary key,
  restaurant_id bigint not null references public.restaurants(id) on delete cascade,
  outlet_id bigint not null,
  staff_id bigint references public.restaurant_staff(id) on delete set null,
  device_id text not null unique,
  device_secret_hash text not null,
  terminal_name text not null,
  machine_hostname text,
  os_platform text,
  app_version text,
  bound_email text not null,
  registered_by_admin_id uuid references auth.users(id) on delete set null,
  is_active boolean not null default true,
  revoked_reason text,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pos_terminals_outlet_fkey
    foreign key (outlet_id, restaurant_id)
    references public.outlets(id, restaurant_id)
    on delete cascade
);

create index if not exists pos_terminals_restaurant_id_idx
  on public.pos_terminals (restaurant_id);
create index if not exists pos_terminals_outlet_rest_idx
  on public.pos_terminals (outlet_id, restaurant_id);
create index if not exists pos_terminals_staff_id_idx
  on public.pos_terminals (staff_id);
create index if not exists pos_terminals_admin_id_idx
  on public.pos_terminals (registered_by_admin_id);

drop trigger if exists trg_pos_terminals_updated_at on public.pos_terminals;
create trigger trg_pos_terminals_updated_at
  before update on public.pos_terminals
  for each row execute function public.set_updated_at();

alter table public.pos_terminals enable row level security;

revoke all on table public.pos_terminals from public, anon, authenticated;
grant all on table public.pos_terminals to service_role;
grant usage, select on all sequences in schema public to authenticated;

-- Authenticated owners/managers & platform admins can view terminal metadata (never device_secret_hash)
grant select (
  id,
  restaurant_id,
  outlet_id,
  staff_id,
  device_id,
  terminal_name,
  machine_hostname,
  os_platform,
  app_version,
  bound_email,
  registered_by_admin_id,
  is_active,
  revoked_reason,
  last_seen_at,
  created_at,
  updated_at
) on public.pos_terminals to authenticated;

drop policy if exists "pos_terminals_select" on public.pos_terminals;
create policy "pos_terminals_select"
  on public.pos_terminals for select
  to authenticated
  using (
    (select private.is_platform_admin())
    or (
      private.is_restaurant_active(restaurant_id)
      and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])
    )
  );
