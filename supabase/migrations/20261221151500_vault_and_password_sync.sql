-- Migration 11: Developer Settings Vault, Owner Password Vault & Two-Way POS PC Sync
-- Safely covers Migration 9 tables if not yet applied, plus PC device password sync columns.

create table if not exists public.saas_developer_settings (
  id integer primary key default 1 check (id = 1),
  developer_password_enc text not null,
  developer_password_hash text not null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_saas_developer_settings_updated_at on public.saas_developer_settings;
create trigger trg_saas_developer_settings_updated_at
  before update on public.saas_developer_settings
  for each row execute function public.set_updated_at();

create table if not exists public.restaurant_owner_secrets (
  restaurant_id bigint primary key references public.restaurants(id) on delete cascade,
  owner_password_enc text,
  pos_owner_password_enc text,
  pos_admin_password_enc text,
  pos_password_updated_at timestamptz,
  pos_password_source text not null default 'developer',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.restaurant_owner_secrets
  alter column owner_password_enc drop not null;

alter table public.restaurant_owner_secrets
  add column if not exists pos_owner_password_enc text;

alter table public.restaurant_owner_secrets
  add column if not exists pos_admin_password_enc text;

alter table public.restaurant_owner_secrets
  add column if not exists pos_password_updated_at timestamptz;

alter table public.restaurant_owner_secrets
  add column if not exists pos_password_source text not null default 'developer';

drop trigger if exists trg_restaurant_owner_secrets_updated_at on public.restaurant_owner_secrets;
create trigger trg_restaurant_owner_secrets_updated_at
  before update on public.restaurant_owner_secrets
  for each row execute function public.set_updated_at();

alter table public.saas_developer_settings enable row level security;
alter table public.restaurant_owner_secrets enable row level security;

revoke all on table public.saas_developer_settings from anon, authenticated, public;
revoke all on table public.restaurant_owner_secrets from anon, authenticated, public;

grant all on table public.saas_developer_settings to service_role;
grant all on table public.restaurant_owner_secrets to service_role;

notify pgrst, 'reload schema';
