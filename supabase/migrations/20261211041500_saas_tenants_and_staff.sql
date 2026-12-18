-- Migration 2: Multi-Tenant SaaS Control Plane, Restaurants, Outlets, Staff, and Service Audit Logs

create table public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text not null default 'Platform Admin',
  created_at timestamptz not null default now()
);

create table public.restaurants (
  id bigint generated always as identity primary key,
  code text not null unique,
  name text not null,
  slug text not null unique,
  owner_name text not null,
  owner_email text not null,
  owner_phone text,
  plan_tier public.plan_tier not null default 'pos_only',
  subscription_status public.subscription_status not null default 'active',
  service_stopped_reason text,
  stopped_at timestamptz,
  plan_expires_at timestamptz,
  monthly_price numeric(10,2) not null default 0.00 check (monthly_price >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index restaurants_status_plan_idx
  on public.restaurants (subscription_status, plan_tier);

create trigger trg_restaurants_updated_at
  before update on public.restaurants
  for each row execute function public.set_updated_at();

create table public.outlets (
  id bigint generated always as identity primary key,
  restaurant_id bigint not null references public.restaurants(id) on delete cascade,
  name text not null,
  code text not null default 'OUTLET-01',
  address text,
  city text,
  state text,
  phone text,
  gstin text,
  fssai_no text,
  invoice_prefix text not null default 'INV',
  currency_symbol text not null default '₹',
  default_tax_rate numeric(5,2) not null default 5.00 check (default_tax_rate >= 0 and default_tax_rate <= 100),
  tax_inclusive boolean not null default false,
  receipt_footer text not null default 'Thank you for dining with us!',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint outlets_restaurant_code_unique unique (restaurant_id, code),
  constraint outlets_id_restaurant_unique unique (id, restaurant_id)
);

create index outlets_restaurant_id_idx on public.outlets (restaurant_id);

create trigger trg_outlets_updated_at
  before update on public.outlets
  for each row execute function public.set_updated_at();

create table public.restaurant_staff (
  id bigint generated always as identity primary key,
  restaurant_id bigint not null references public.restaurants(id) on delete cascade,
  outlet_id bigint not null,
  user_id uuid unique references auth.users(id) on delete set null,
  full_name text not null,
  email text,
  phone text,
  role public.staff_role not null,
  pin_code text not null default '1234' check (char_length(pin_code) between 4 and 8),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint restaurant_staff_outlet_fkey
    foreign key (outlet_id, restaurant_id)
    references public.outlets(id, restaurant_id)
    on delete cascade
);

create index restaurant_staff_restaurant_id_idx on public.restaurant_staff (restaurant_id);
create index restaurant_staff_outlet_id_idx on public.restaurant_staff (outlet_id);
create index restaurant_staff_user_id_idx on public.restaurant_staff (user_id);

create trigger trg_restaurant_staff_updated_at
  before update on public.restaurant_staff
  for each row execute function public.set_updated_at();

create table public.service_audit_logs (
  id bigint generated always as identity primary key,
  restaurant_id bigint not null references public.restaurants(id) on delete cascade,
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null,
  previous_status public.subscription_status,
  new_status public.subscription_status,
  previous_plan public.plan_tier,
  new_plan public.plan_tier,
  reason text,
  created_at timestamptz not null default now()
);

create index service_audit_logs_restaurant_id_idx on public.service_audit_logs (restaurant_id, created_at desc);
create index service_audit_logs_actor_user_id_idx on public.service_audit_logs (actor_user_id);
