-- Migration 5: Grants, Private RLS Helpers, Multi-Tenant + Plan + Kill-Switch RLS Policies, and Realtime

-- 1. Explicit schema and table grants (required in Supabase 2026+)
grant usage on schema public to authenticated, service_role;

-- Revoke anon access on all operational tables
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;

-- Grant service_role full access for server-side admin/SaaS provisioning
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

-- Grant authenticated least-privilege table permissions (RLS still governs row access)
grant select on public.platform_admins to authenticated;
grant select, insert, update, delete on public.restaurants to authenticated;
grant select, insert, update, delete on public.outlets to authenticated;
grant select, insert, update, delete on public.restaurant_staff to authenticated;
grant select, insert on public.service_audit_logs to authenticated;

grant select, insert, update, delete on public.kitchen_stations to authenticated;
grant select, insert, update, delete on public.dining_areas to authenticated;
grant select, insert, update, delete on public.dining_tables to authenticated;
grant select, insert, update, delete on public.menu_categories to authenticated;
grant select, insert, update, delete on public.menu_items to authenticated;
grant select, insert, update, delete on public.item_variants to authenticated;
grant select, insert, update, delete on public.addon_groups to authenticated;
grant select, insert, update, delete on public.addon_items to authenticated;
grant select, insert, update, delete on public.menu_item_addon_groups to authenticated;

grant select, insert, update, delete on public.customers to authenticated;
grant select, insert, update on public.invoice_counters to authenticated;
grant select, insert, update on public.kot_counters to authenticated;
grant select, insert, update, delete on public.orders to authenticated;
grant select, insert, update, delete on public.order_items to authenticated;
grant select, insert, update, delete on public.kots to authenticated;
grant select, insert, update, delete on public.kot_items to authenticated;
grant select, insert, update, delete on public.payments to authenticated;

grant usage, select on all sequences in schema public to authenticated;

-- 2. Private security-definer helper functions (never accept arbitrary user_id; always check auth.uid())
create or replace function private.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and exists (
      select 1
      from public.platform_admins pa
      where pa.user_id = (select auth.uid())
    );
$$;

create or replace function private.is_restaurant_member(p_restaurant_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and exists (
      select 1
      from public.restaurant_staff rs
      where rs.restaurant_id = p_restaurant_id
        and rs.user_id = (select auth.uid())
        and rs.is_active = true
    );
$$;

create or replace function private.has_staff_role(
  p_restaurant_id bigint,
  p_roles public.staff_role[]
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and exists (
      select 1
      from public.restaurant_staff rs
      where rs.restaurant_id = p_restaurant_id
        and rs.user_id = (select auth.uid())
        and rs.is_active = true
        and rs.role = any(p_roles)
    );
$$;

create or replace function private.is_restaurant_active(p_restaurant_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.restaurants r
    where r.id = p_restaurant_id
      and r.subscription_status in ('active', 'trial')
      and (r.plan_expires_at is null or r.plan_expires_at > now())
  );
$$;

create or replace function private.has_waiter_kds_plan(p_restaurant_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.restaurants r
    where r.id = p_restaurant_id
      and r.plan_tier = 'pos_waiter_kds'
      and r.subscription_status in ('active', 'trial')
      and (r.plan_expires_at is null or r.plan_expires_at > now())
  );
$$;

create or replace function private.can_access_pos_ops(p_restaurant_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and (
      private.is_platform_admin()
      or (
        private.is_restaurant_active(p_restaurant_id)
        and exists (
          select 1
          from public.restaurant_staff rs
          join public.restaurants r on r.id = rs.restaurant_id
          where rs.restaurant_id = p_restaurant_id
            and rs.user_id = (select auth.uid())
            and rs.is_active = true
            and (
              rs.role in ('owner', 'manager', 'cashier')
              or (
                rs.role in ('waiter', 'kitchen')
                and r.plan_tier = 'pos_waiter_kds'
              )
            )
        )
      )
    );
$$;

revoke all on function private.is_platform_admin() from public, anon;
revoke all on function private.is_restaurant_member(bigint) from public, anon;
revoke all on function private.has_staff_role(bigint, public.staff_role[]) from public, anon;
revoke all on function private.is_restaurant_active(bigint) from public, anon;
revoke all on function private.has_waiter_kds_plan(bigint) from public, anon;
revoke all on function private.can_access_pos_ops(bigint) from public, anon;

grant execute on function private.is_platform_admin() to authenticated, service_role;
grant execute on function private.is_restaurant_member(bigint) to authenticated, service_role;
grant execute on function private.has_staff_role(bigint, public.staff_role[]) to authenticated, service_role;
grant execute on function private.is_restaurant_active(bigint) to authenticated, service_role;
grant execute on function private.has_waiter_kds_plan(bigint) to authenticated, service_role;
grant execute on function private.can_access_pos_ops(bigint) to authenticated, service_role;

-- 3. Enable RLS on every public table
alter table public.platform_admins enable row level security;
alter table public.restaurants enable row level security;
alter table public.outlets enable row level security;
alter table public.restaurant_staff enable row level security;
alter table public.service_audit_logs enable row level security;

alter table public.kitchen_stations enable row level security;
alter table public.dining_areas enable row level security;
alter table public.dining_tables enable row level security;
alter table public.menu_categories enable row level security;
alter table public.menu_items enable row level security;
alter table public.item_variants enable row level security;
alter table public.addon_groups enable row level security;
alter table public.addon_items enable row level security;
alter table public.menu_item_addon_groups enable row level security;

alter table public.customers enable row level security;
alter table public.invoice_counters enable row level security;
alter table public.kot_counters enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.kots enable row level security;
alter table public.kot_items enable row level security;
alter table public.payments enable row level security;

-- 4. Control-plane RLS policies

-- platform_admins: users can check if they themselves are platform admin
create policy "platform_admins_self_select"
  on public.platform_admins for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- restaurants: platform admin has full control; staff can always read their restaurant status (to display kill-switch reason)
create policy "restaurants_select_member_or_admin"
  on public.restaurants for select
  to authenticated
  using (
    (select private.is_platform_admin())
    or private.is_restaurant_member(id)
  );

create policy "restaurants_admin_insert"
  on public.restaurants for insert
  to authenticated
  with check ((select private.is_platform_admin()));

create policy "restaurants_admin_update"
  on public.restaurants for update
  to authenticated
  using ((select private.is_platform_admin()))
  with check ((select private.is_platform_admin()));

create policy "restaurants_admin_delete"
  on public.restaurants for delete
  to authenticated
  using ((select private.is_platform_admin()));

-- outlets: readable by restaurant members & platform admin; updatable by owner/manager (when active) or platform admin
create policy "outlets_select_member_or_admin"
  on public.outlets for select
  to authenticated
  using (
    (select private.is_platform_admin())
    or private.is_restaurant_member(restaurant_id)
  );

create policy "outlets_insert_admin"
  on public.outlets for insert
  to authenticated
  with check ((select private.is_platform_admin()));

create policy "outlets_update_owner_or_admin"
  on public.outlets for update
  to authenticated
  using (
    (select private.is_platform_admin())
    or (
      private.is_restaurant_active(restaurant_id)
      and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])
    )
  )
  with check (
    (select private.is_platform_admin())
    or (
      private.is_restaurant_active(restaurant_id)
      and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])
    )
  );

create policy "outlets_delete_admin"
  on public.outlets for delete
  to authenticated
  using ((select private.is_platform_admin()));

-- restaurant_staff: staff can read colleagues in their restaurant; owner/manager/platform_admin can manage
create policy "restaurant_staff_select_member_or_admin"
  on public.restaurant_staff for select
  to authenticated
  using (
    (select private.is_platform_admin())
    or user_id = (select auth.uid())
    or private.is_restaurant_member(restaurant_id)
  );

create policy "restaurant_staff_insert_owner_or_admin"
  on public.restaurant_staff for insert
  to authenticated
  with check (
    (select private.is_platform_admin())
    or (
      private.is_restaurant_active(restaurant_id)
      and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])
    )
  );

create policy "restaurant_staff_update_owner_or_admin"
  on public.restaurant_staff for update
  to authenticated
  using (
    (select private.is_platform_admin())
    or (
      private.is_restaurant_active(restaurant_id)
      and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])
    )
  )
  with check (
    (select private.is_platform_admin())
    or (
      private.is_restaurant_active(restaurant_id)
      and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])
    )
  );

create policy "restaurant_staff_delete_owner_or_admin"
  on public.restaurant_staff for delete
  to authenticated
  using (
    (select private.is_platform_admin())
    or (
      private.is_restaurant_active(restaurant_id)
      and private.has_staff_role(restaurant_id, array['owner']::public.staff_role[])
    )
  );

-- service_audit_logs: visible & writable by platform admin, readable by owner
create policy "service_audit_logs_select"
  on public.service_audit_logs for select
  to authenticated
  using (
    (select private.is_platform_admin())
    or private.has_staff_role(restaurant_id, array['owner']::public.staff_role[])
  );

create policy "service_audit_logs_insert_admin"
  on public.service_audit_logs for insert
  to authenticated
  with check ((select private.is_platform_admin()));

-- 5. Catalog, Areas & Tables RLS (blocked automatically when restaurant is suspended)
create policy "kitchen_stations_select"
  on public.kitchen_stations for select
  to authenticated
  using (private.can_access_pos_ops(restaurant_id));

create policy "kitchen_stations_manage"
  on public.kitchen_stations for all
  to authenticated
  using (
    (select private.is_platform_admin())
    or (
      private.is_restaurant_active(restaurant_id)
      and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])
    )
  )
  with check (
    (select private.is_platform_admin())
    or (
      private.is_restaurant_active(restaurant_id)
      and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])
    )
  );

create policy "dining_areas_select"
  on public.dining_areas for select
  to authenticated
  using (private.can_access_pos_ops(restaurant_id));

create policy "dining_areas_manage"
  on public.dining_areas for all
  to authenticated
  using (
    (select private.is_platform_admin())
    or (
      private.is_restaurant_active(restaurant_id)
      and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])
    )
  )
  with check (
    (select private.is_platform_admin())
    or (
      private.is_restaurant_active(restaurant_id)
      and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])
    )
  );

create policy "dining_tables_select"
  on public.dining_tables for select
  to authenticated
  using (private.can_access_pos_ops(restaurant_id));

create policy "dining_tables_insert_delete_manager"
  on public.dining_tables for insert
  to authenticated
  with check (
    (select private.is_platform_admin())
    or (
      private.is_restaurant_active(restaurant_id)
      and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])
    )
  );

create policy "dining_tables_update_pos_staff"
  on public.dining_tables for update
  to authenticated
  using (private.can_access_pos_ops(restaurant_id))
  with check (private.can_access_pos_ops(restaurant_id));

create policy "dining_tables_delete_manager"
  on public.dining_tables for delete
  to authenticated
  using (
    (select private.is_platform_admin())
    or (
      private.is_restaurant_active(restaurant_id)
      and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])
    )
  );

create policy "menu_categories_select"
  on public.menu_categories for select
  to authenticated
  using (private.can_access_pos_ops(restaurant_id));

create policy "menu_categories_manage"
  on public.menu_categories for all
  to authenticated
  using (
    (select private.is_platform_admin())
    or (
      private.is_restaurant_active(restaurant_id)
      and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])
    )
  )
  with check (
    (select private.is_platform_admin())
    or (
      private.is_restaurant_active(restaurant_id)
      and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])
    )
  );

create policy "menu_items_select"
  on public.menu_items for select
  to authenticated
  using (private.can_access_pos_ops(restaurant_id));

create policy "menu_items_manage"
  on public.menu_items for all
  to authenticated
  using (
    (select private.is_platform_admin())
    or (
      private.is_restaurant_active(restaurant_id)
      and private.has_staff_role(restaurant_id, array['owner', 'manager', 'cashier']::public.staff_role[])
    )
  )
  with check (
    (select private.is_platform_admin())
    or (
      private.is_restaurant_active(restaurant_id)
      and private.has_staff_role(restaurant_id, array['owner', 'manager', 'cashier']::public.staff_role[])
    )
  );

create policy "item_variants_select"
  on public.item_variants for select
  to authenticated
  using (private.can_access_pos_ops(restaurant_id));

create policy "item_variants_manage"
  on public.item_variants for all
  to authenticated
  using (
    (select private.is_platform_admin())
    or (
      private.is_restaurant_active(restaurant_id)
      and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])
    )
  )
  with check (
    (select private.is_platform_admin())
    or (
      private.is_restaurant_active(restaurant_id)
      and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])
    )
  );

create policy "addon_groups_select"
  on public.addon_groups for select
  to authenticated
  using (private.can_access_pos_ops(restaurant_id));

create policy "addon_groups_manage"
  on public.addon_groups for all
  to authenticated
  using (
    (select private.is_platform_admin())
    or (
      private.is_restaurant_active(restaurant_id)
      and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])
    )
  )
  with check (
    (select private.is_platform_admin())
    or (
      private.is_restaurant_active(restaurant_id)
      and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])
    )
  );

create policy "addon_items_select"
  on public.addon_items for select
  to authenticated
  using (private.can_access_pos_ops(restaurant_id));

create policy "addon_items_manage"
  on public.addon_items for all
  to authenticated
  using (
    (select private.is_platform_admin())
    or (
      private.is_restaurant_active(restaurant_id)
      and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])
    )
  )
  with check (
    (select private.is_platform_admin())
    or (
      private.is_restaurant_active(restaurant_id)
      and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])
    )
  );

create policy "menu_item_addon_groups_select"
  on public.menu_item_addon_groups for select
  to authenticated
  using (private.can_access_pos_ops(restaurant_id));

create policy "menu_item_addon_groups_manage"
  on public.menu_item_addon_groups for all
  to authenticated
  using (
    (select private.is_platform_admin())
    or (
      private.is_restaurant_active(restaurant_id)
      and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])
    )
  )
  with check (
    (select private.is_platform_admin())
    or (
      private.is_restaurant_active(restaurant_id)
      and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])
    )
  );

-- 6. Customers, Counters, Orders, KOTs, Payments RLS
create policy "customers_pos_ops"
  on public.customers for all
  to authenticated
  using (private.can_access_pos_ops(restaurant_id))
  with check (private.can_access_pos_ops(restaurant_id));

create policy "invoice_counters_pos_ops"
  on public.invoice_counters for all
  to authenticated
  using (
    exists (
      select 1 from public.outlets o
      where o.id = outlet_id and private.can_access_pos_ops(o.restaurant_id)
    )
  )
  with check (
    exists (
      select 1 from public.outlets o
      where o.id = outlet_id and private.can_access_pos_ops(o.restaurant_id)
    )
  );

create policy "kot_counters_pos_ops"
  on public.kot_counters for all
  to authenticated
  using (
    exists (
      select 1 from public.outlets o
      where o.id = outlet_id and private.can_access_pos_ops(o.restaurant_id)
    )
  )
  with check (
    exists (
      select 1 from public.outlets o
      where o.id = outlet_id and private.can_access_pos_ops(o.restaurant_id)
    )
  );

create policy "orders_select_ops"
  on public.orders for select
  to authenticated
  using (private.can_access_pos_ops(restaurant_id));

create policy "orders_write_ops"
  on public.orders for insert
  to authenticated
  with check (private.can_access_pos_ops(restaurant_id));

create policy "orders_update_ops"
  on public.orders for update
  to authenticated
  using (private.can_access_pos_ops(restaurant_id))
  with check (private.can_access_pos_ops(restaurant_id));

create policy "orders_delete_owner_manager"
  on public.orders for delete
  to authenticated
  using (
    private.is_restaurant_active(restaurant_id)
    and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])
  );

create policy "order_items_ops"
  on public.order_items for all
  to authenticated
  using (private.can_access_pos_ops(restaurant_id))
  with check (private.can_access_pos_ops(restaurant_id));

-- KOTs: readable by active staff; Plan 2 ('pos_waiter_kds') required for Waiter/Kitchen or KDS progression
create policy "kots_select_ops"
  on public.kots for select
  to authenticated
  using (private.can_access_pos_ops(restaurant_id));

create policy "kots_insert_ops"
  on public.kots for insert
  to authenticated
  with check (private.can_access_pos_ops(restaurant_id));

create policy "kots_update_ops"
  on public.kots for update
  to authenticated
  using (
    private.can_access_pos_ops(restaurant_id)
    and (
      private.has_waiter_kds_plan(restaurant_id)
      or private.has_staff_role(restaurant_id, array['owner', 'manager', 'cashier']::public.staff_role[])
    )
  )
  with check (
    private.can_access_pos_ops(restaurant_id)
    and (
      private.has_waiter_kds_plan(restaurant_id)
      or private.has_staff_role(restaurant_id, array['owner', 'manager', 'cashier']::public.staff_role[])
    )
  );

create policy "kot_items_select_ops"
  on public.kot_items for select
  to authenticated
  using (private.can_access_pos_ops(restaurant_id));

create policy "kot_items_insert_ops"
  on public.kot_items for insert
  to authenticated
  with check (private.can_access_pos_ops(restaurant_id));

create policy "kot_items_update_ops"
  on public.kot_items for update
  to authenticated
  using (
    private.can_access_pos_ops(restaurant_id)
    and (
      private.has_waiter_kds_plan(restaurant_id)
      or private.has_staff_role(restaurant_id, array['owner', 'manager', 'cashier']::public.staff_role[])
    )
  )
  with check (
    private.can_access_pos_ops(restaurant_id)
    and (
      private.has_waiter_kds_plan(restaurant_id)
      or private.has_staff_role(restaurant_id, array['owner', 'manager', 'cashier']::public.staff_role[])
    )
  );

-- Payments: only cashier, manager, owner (or platform admin)
create policy "payments_select_cashier_plus"
  on public.payments for select
  to authenticated
  using (
    (select private.is_platform_admin())
    or (
      private.is_restaurant_active(restaurant_id)
      and private.has_staff_role(restaurant_id, array['owner', 'manager', 'cashier']::public.staff_role[])
    )
  );

create policy "payments_insert_cashier_plus"
  on public.payments for insert
  to authenticated
  with check (
    private.is_restaurant_active(restaurant_id)
    and private.has_staff_role(restaurant_id, array['owner', 'manager', 'cashier']::public.staff_role[])
  );

-- 7. Enable Supabase Realtime for live POS tables, KDS, Waiter sync, and Kill-switch status
alter publication supabase_realtime add table
  public.restaurants,
  public.dining_tables,
  public.orders,
  public.kots,
  public.kot_items;
