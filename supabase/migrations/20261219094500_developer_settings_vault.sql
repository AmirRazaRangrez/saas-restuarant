-- Migration 9: Server-only SaaS Developer Password Vault & Owner Password Vault

create table if not exists public.saas_developer_settings (
  id integer primary key default 1 check (id = 1),
  developer_password_enc text not null,
  developer_password_hash text not null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_saas_developer_settings_updated_at
  before update on public.saas_developer_settings
  for each row execute function public.set_updated_at();

create table if not exists public.restaurant_owner_secrets (
  restaurant_id bigint primary key references public.restaurants(id) on delete cascade,
  owner_password_enc text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_restaurant_owner_secrets_updated_at
  before update on public.restaurant_owner_secrets
  for each row execute function public.set_updated_at();

alter table public.saas_developer_settings enable row level security;
alter table public.restaurant_owner_secrets enable row level security;

revoke all on table public.saas_developer_settings from anon, authenticated, public;
revoke all on table public.restaurant_owner_secrets from anon, authenticated, public;

grant all on table public.saas_developer_settings to service_role;
grant all on table public.restaurant_owner_secrets to service_role;
