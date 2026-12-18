-- Migration 4: Customers, Counters, Orders, Order Items, KOTs, KOT Items, and Payments

create table public.customers (
  id bigint generated always as identity primary key,
  restaurant_id bigint not null references public.restaurants(id) on delete cascade,
  name text not null,
  phone text not null,
  email text,
  address text,
  total_visits integer not null default 0,
  total_spent numeric(12,2) not null default 0.00,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint customers_restaurant_phone_unique unique (restaurant_id, phone),
  constraint customers_id_restaurant_unique unique (id, restaurant_id)
);

create index customers_restaurant_id_idx on public.customers (restaurant_id);

create trigger trg_customers_updated_at
  before update on public.customers
  for each row execute function public.set_updated_at();

create table public.invoice_counters (
  outlet_id bigint not null references public.outlets(id) on delete cascade,
  financial_year text not null,
  last_number integer not null default 0,
  primary key (outlet_id, financial_year)
);

create table public.kot_counters (
  outlet_id bigint not null references public.outlets(id) on delete cascade,
  business_date date not null,
  last_number integer not null default 0,
  primary key (outlet_id, business_date)
);

create table public.orders (
  id bigint generated always as identity primary key,
  restaurant_id bigint not null references public.restaurants(id) on delete cascade,
  outlet_id bigint not null,
  table_id bigint,
  customer_id bigint,
  waiter_id bigint references public.restaurant_staff(id) on delete set null,
  cashier_id bigint references public.restaurant_staff(id) on delete set null,
  order_number text not null,
  invoice_number text,
  order_type public.order_type not null default 'dine_in',
  status public.order_status not null default 'open',
  pax integer not null default 1 check (pax > 0),
  customer_name text,
  customer_phone text,
  delivery_address text,
  subtotal numeric(12,2) not null default 0.00,
  discount_percent numeric(5,2) not null default 0.00 check (discount_percent >= 0 and discount_percent <= 100),
  discount_amount numeric(12,2) not null default 0.00 check (discount_amount >= 0),
  packaging_charge numeric(10,2) not null default 0.00 check (packaging_charge >= 0),
  service_charge numeric(10,2) not null default 0.00 check (service_charge >= 0),
  cgst_amount numeric(12,2) not null default 0.00,
  sgst_amount numeric(12,2) not null default 0.00,
  round_off numeric(6,2) not null default 0.00,
  grand_total numeric(12,2) not null default 0.00,
  notes text,
  cancel_reason text,
  settled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint orders_outlet_fkey
    foreign key (outlet_id, restaurant_id) references public.outlets(id, restaurant_id) on delete cascade,
  constraint orders_table_fkey
    foreign key (table_id, restaurant_id) references public.dining_tables(id, restaurant_id) on delete set null,
  constraint orders_customer_fkey
    foreign key (customer_id, restaurant_id) references public.customers(id, restaurant_id) on delete set null,
  constraint orders_outlet_invoice_unique unique (outlet_id, invoice_number),
  constraint orders_id_restaurant_unique unique (id, restaurant_id)
);

create index orders_restaurant_id_idx on public.orders (restaurant_id);
create index orders_outlet_status_created_idx on public.orders (outlet_id, status, created_at desc);
create index orders_table_id_idx on public.orders (table_id);
create index orders_customer_id_idx on public.orders (customer_id);
create index orders_waiter_id_idx on public.orders (waiter_id);
create index orders_cashier_id_idx on public.orders (cashier_id);
create index orders_settled_at_idx on public.orders (outlet_id, settled_at desc) where status = 'settled';

create trigger trg_orders_updated_at
  before update on public.orders
  for each row execute function public.set_updated_at();

-- Link dining_tables.current_order_id safely now that orders exists
alter table public.dining_tables
  add constraint dining_tables_current_order_fkey
  foreign key (current_order_id) references public.orders(id) on delete set null;

create index dining_tables_current_order_id_idx on public.dining_tables (current_order_id);

create table public.order_items (
  id bigint generated always as identity primary key,
  restaurant_id bigint not null references public.restaurants(id) on delete cascade,
  outlet_id bigint not null,
  order_id bigint not null,
  menu_item_id bigint references public.menu_items(id) on delete set null,
  variant_id bigint references public.item_variants(id) on delete set null,
  station_id bigint references public.kitchen_stations(id) on delete set null,
  item_name text not null,
  variant_name text,
  addons_json jsonb not null default '[]'::jsonb,
  unit_price numeric(10,2) not null check (unit_price >= 0),
  addons_total numeric(10,2) not null default 0.00 check (addons_total >= 0),
  quantity integer not null check (quantity > 0),
  tax_rate numeric(5,2) not null default 5.00 check (tax_rate >= 0 and tax_rate <= 100),
  tax_amount numeric(10,2) not null default 0.00,
  line_total numeric(12,2) not null default 0.00,
  notes text,
  is_kot_sent boolean not null default false,
  is_cancelled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint order_items_outlet_fkey
    foreign key (outlet_id, restaurant_id) references public.outlets(id, restaurant_id) on delete cascade,
  constraint order_items_order_fkey
    foreign key (order_id, restaurant_id) references public.orders(id, restaurant_id) on delete cascade,
  constraint order_items_id_restaurant_unique unique (id, restaurant_id)
);

create index order_items_restaurant_id_idx on public.order_items (restaurant_id);
create index order_items_outlet_id_idx on public.order_items (outlet_id);
create index order_items_order_id_idx on public.order_items (order_id);
create index order_items_menu_item_id_idx on public.order_items (menu_item_id);
create index order_items_variant_id_idx on public.order_items (variant_id);
create index order_items_station_id_idx on public.order_items (station_id);

create trigger trg_order_items_updated_at
  before update on public.order_items
  for each row execute function public.set_updated_at();

create table public.kots (
  id bigint generated always as identity primary key,
  restaurant_id bigint not null references public.restaurants(id) on delete cascade,
  outlet_id bigint not null,
  order_id bigint not null,
  table_id bigint references public.dining_tables(id) on delete set null,
  station_id bigint references public.kitchen_stations(id) on delete set null,
  kot_number integer not null,
  status public.kot_status not null default 'pending',
  station_name text not null default 'Main Kitchen',
  table_label text,
  waiter_name text,
  order_type public.order_type not null default 'dine_in',
  notes text,
  started_at timestamptz,
  ready_at timestamptz,
  served_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint kots_outlet_fkey
    foreign key (outlet_id, restaurant_id) references public.outlets(id, restaurant_id) on delete cascade,
  constraint kots_order_fkey
    foreign key (order_id, restaurant_id) references public.orders(id, restaurant_id) on delete cascade,
  constraint kots_id_restaurant_unique unique (id, restaurant_id)
);

create index kots_restaurant_id_idx on public.kots (restaurant_id);
create index kots_outlet_status_created_idx on public.kots (outlet_id, status, created_at asc);
create index kots_order_id_idx on public.kots (order_id);
create index kots_table_id_idx on public.kots (table_id);
create index kots_station_id_idx on public.kots (station_id);

create trigger trg_kots_updated_at
  before update on public.kots
  for each row execute function public.set_updated_at();

create table public.kot_items (
  id bigint generated always as identity primary key,
  restaurant_id bigint not null references public.restaurants(id) on delete cascade,
  kot_id bigint not null,
  order_item_id bigint,
  station_id bigint references public.kitchen_stations(id) on delete set null,
  item_name text not null,
  variant_name text,
  addons_summary text,
  quantity integer not null check (quantity > 0),
  notes text,
  status public.kot_status not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint kot_items_kot_fkey
    foreign key (kot_id, restaurant_id) references public.kots(id, restaurant_id) on delete cascade,
  constraint kot_items_order_item_fkey
    foreign key (order_item_id, restaurant_id) references public.order_items(id, restaurant_id) on delete set null
);

create index kot_items_restaurant_id_idx on public.kot_items (restaurant_id);
create index kot_items_kot_id_idx on public.kot_items (kot_id);
create index kot_items_order_item_id_idx on public.kot_items (order_item_id);
create index kot_items_station_id_idx on public.kot_items (station_id);

create trigger trg_kot_items_updated_at
  before update on public.kot_items
  for each row execute function public.set_updated_at();

create table public.payments (
  id bigint generated always as identity primary key,
  restaurant_id bigint not null references public.restaurants(id) on delete cascade,
  outlet_id bigint not null,
  order_id bigint not null,
  method public.payment_method not null default 'cash',
  amount numeric(12,2) not null check (amount >= 0),
  reference_no text,
  split_details_json jsonb not null default '[]'::jsonb,
  collected_by bigint references public.restaurant_staff(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint payments_outlet_fkey
    foreign key (outlet_id, restaurant_id) references public.outlets(id, restaurant_id) on delete cascade,
  constraint payments_order_fkey
    foreign key (order_id, restaurant_id) references public.orders(id, restaurant_id) on delete cascade
);

create index payments_restaurant_id_idx on public.payments (restaurant_id);
create index payments_outlet_created_idx on public.payments (outlet_id, created_at desc);
create index payments_order_id_idx on public.payments (order_id);
create index payments_collected_by_idx on public.payments (collected_by);
