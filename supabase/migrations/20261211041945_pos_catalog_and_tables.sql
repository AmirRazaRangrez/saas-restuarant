-- Migration 3: Kitchen Stations, Dining Areas & Tables, Menu Categories, Items, Variants, and Add-ons

create table public.kitchen_stations (
  id bigint generated always as identity primary key,
  restaurant_id bigint not null references public.restaurants(id) on delete cascade,
  outlet_id bigint not null,
  name text not null,
  code text not null,
  printer_name text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint kitchen_stations_outlet_fkey
    foreign key (outlet_id, restaurant_id) references public.outlets(id, restaurant_id) on delete cascade,
  constraint kitchen_stations_outlet_code_unique unique (outlet_id, code),
  constraint kitchen_stations_id_restaurant_unique unique (id, restaurant_id)
);

create index kitchen_stations_restaurant_id_idx on public.kitchen_stations (restaurant_id);
create index kitchen_stations_outlet_id_idx on public.kitchen_stations (outlet_id);

create trigger trg_kitchen_stations_updated_at
  before update on public.kitchen_stations
  for each row execute function public.set_updated_at();

create table public.dining_areas (
  id bigint generated always as identity primary key,
  restaurant_id bigint not null references public.restaurants(id) on delete cascade,
  outlet_id bigint not null,
  name text not null,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint dining_areas_outlet_fkey
    foreign key (outlet_id, restaurant_id) references public.outlets(id, restaurant_id) on delete cascade,
  constraint dining_areas_id_restaurant_unique unique (id, restaurant_id)
);

create index dining_areas_restaurant_id_idx on public.dining_areas (restaurant_id);
create index dining_areas_outlet_id_idx on public.dining_areas (outlet_id);

create trigger trg_dining_areas_updated_at
  before update on public.dining_areas
  for each row execute function public.set_updated_at();

create table public.dining_tables (
  id bigint generated always as identity primary key,
  restaurant_id bigint not null references public.restaurants(id) on delete cascade,
  outlet_id bigint not null,
  area_id bigint not null,
  table_number text not null,
  capacity integer not null default 4 check (capacity > 0),
  status public.table_status not null default 'vacant',
  current_order_id bigint,
  assigned_waiter_id bigint references public.restaurant_staff(id) on delete set null,
  occupied_at timestamptz,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint dining_tables_outlet_fkey
    foreign key (outlet_id, restaurant_id) references public.outlets(id, restaurant_id) on delete cascade,
  constraint dining_tables_area_fkey
    foreign key (area_id, restaurant_id) references public.dining_areas(id, restaurant_id) on delete cascade,
  constraint dining_tables_outlet_number_unique unique (outlet_id, table_number),
  constraint dining_tables_id_restaurant_unique unique (id, restaurant_id)
);

create index dining_tables_restaurant_id_idx on public.dining_tables (restaurant_id);
create index dining_tables_outlet_id_idx on public.dining_tables (outlet_id);
create index dining_tables_area_id_idx on public.dining_tables (area_id);
create index dining_tables_assigned_waiter_id_idx on public.dining_tables (assigned_waiter_id);

create trigger trg_dining_tables_updated_at
  before update on public.dining_tables
  for each row execute function public.set_updated_at();

create table public.menu_categories (
  id bigint generated always as identity primary key,
  restaurant_id bigint not null references public.restaurants(id) on delete cascade,
  outlet_id bigint not null,
  name text not null,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint menu_categories_outlet_fkey
    foreign key (outlet_id, restaurant_id) references public.outlets(id, restaurant_id) on delete cascade,
  constraint menu_categories_id_restaurant_unique unique (id, restaurant_id)
);

create index menu_categories_restaurant_id_idx on public.menu_categories (restaurant_id);
create index menu_categories_outlet_id_idx on public.menu_categories (outlet_id);

create trigger trg_menu_categories_updated_at
  before update on public.menu_categories
  for each row execute function public.set_updated_at();

create table public.menu_items (
  id bigint generated always as identity primary key,
  restaurant_id bigint not null references public.restaurants(id) on delete cascade,
  outlet_id bigint not null,
  category_id bigint not null,
  station_id bigint,
  shortcode text,
  name text not null,
  description text,
  food_type public.food_type not null default 'veg',
  base_price numeric(10,2) not null check (base_price >= 0),
  tax_rate numeric(5,2) not null default 5.00 check (tax_rate >= 0 and tax_rate <= 100),
  is_favorite boolean not null default false,
  is_available boolean not null default true,
  has_variants boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint menu_items_outlet_fkey
    foreign key (outlet_id, restaurant_id) references public.outlets(id, restaurant_id) on delete cascade,
  constraint menu_items_category_fkey
    foreign key (category_id, restaurant_id) references public.menu_categories(id, restaurant_id) on delete cascade,
  constraint menu_items_station_fkey
    foreign key (station_id, restaurant_id) references public.kitchen_stations(id, restaurant_id) on delete set null,
  constraint menu_items_id_restaurant_unique unique (id, restaurant_id)
);

create index menu_items_restaurant_id_idx on public.menu_items (restaurant_id);
create index menu_items_outlet_id_idx on public.menu_items (outlet_id);
create index menu_items_category_id_idx on public.menu_items (category_id);
create index menu_items_station_id_idx on public.menu_items (station_id);
create index menu_items_shortcode_idx on public.menu_items (outlet_id, shortcode);

create trigger trg_menu_items_updated_at
  before update on public.menu_items
  for each row execute function public.set_updated_at();

create table public.item_variants (
  id bigint generated always as identity primary key,
  restaurant_id bigint not null references public.restaurants(id) on delete cascade,
  menu_item_id bigint not null,
  name text not null,
  price numeric(10,2) not null check (price >= 0),
  is_default boolean not null default false,
  is_available boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  constraint item_variants_item_fkey
    foreign key (menu_item_id, restaurant_id) references public.menu_items(id, restaurant_id) on delete cascade
);

create index item_variants_restaurant_id_idx on public.item_variants (restaurant_id);
create index item_variants_menu_item_id_idx on public.item_variants (menu_item_id);

create table public.addon_groups (
  id bigint generated always as identity primary key,
  restaurant_id bigint not null references public.restaurants(id) on delete cascade,
  outlet_id bigint not null,
  name text not null,
  min_select integer not null default 0 check (min_select >= 0),
  max_select integer not null default 5 check (max_select >= min_select),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint addon_groups_outlet_fkey
    foreign key (outlet_id, restaurant_id) references public.outlets(id, restaurant_id) on delete cascade,
  constraint addon_groups_id_restaurant_unique unique (id, restaurant_id)
);

create index addon_groups_restaurant_id_idx on public.addon_groups (restaurant_id);
create index addon_groups_outlet_id_idx on public.addon_groups (outlet_id);

create table public.addon_items (
  id bigint generated always as identity primary key,
  restaurant_id bigint not null references public.restaurants(id) on delete cascade,
  addon_group_id bigint not null,
  name text not null,
  price numeric(10,2) not null default 0.00 check (price >= 0),
  food_type public.food_type not null default 'veg',
  is_available boolean not null default true,
  created_at timestamptz not null default now(),
  constraint addon_items_group_fkey
    foreign key (addon_group_id, restaurant_id) references public.addon_groups(id, restaurant_id) on delete cascade
);

create index addon_items_restaurant_id_idx on public.addon_items (restaurant_id);
create index addon_items_addon_group_id_idx on public.addon_items (addon_group_id);

create table public.menu_item_addon_groups (
  restaurant_id bigint not null references public.restaurants(id) on delete cascade,
  menu_item_id bigint not null,
  addon_group_id bigint not null,
  primary key (menu_item_id, addon_group_id),
  constraint menu_item_addon_groups_item_fkey
    foreign key (menu_item_id, restaurant_id) references public.menu_items(id, restaurant_id) on delete cascade,
  constraint menu_item_addon_groups_group_fkey
    foreign key (addon_group_id, restaurant_id) references public.addon_groups(id, restaurant_id) on delete cascade
);

create index menu_item_addon_groups_restaurant_id_idx on public.menu_item_addon_groups (restaurant_id);
create index menu_item_addon_groups_addon_group_id_idx on public.menu_item_addon_groups (addon_group_id);
