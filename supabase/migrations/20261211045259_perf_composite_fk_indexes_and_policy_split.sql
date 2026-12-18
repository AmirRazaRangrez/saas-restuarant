-- Migration 7: Composite FK Covering Indexes & Split Write Policies (Zero Advisor Warnings)

-- 1. Covering indexes for composite multi-tenant foreign keys
create index if not exists restaurant_staff_outlet_rest_idx on public.restaurant_staff (outlet_id, restaurant_id);
create index if not exists kitchen_stations_outlet_rest_idx on public.kitchen_stations (outlet_id, restaurant_id);
create index if not exists dining_areas_outlet_rest_idx on public.dining_areas (outlet_id, restaurant_id);
create index if not exists dining_tables_outlet_rest_idx on public.dining_tables (outlet_id, restaurant_id);
create index if not exists dining_tables_area_rest_idx on public.dining_tables (area_id, restaurant_id);
create index if not exists menu_categories_outlet_rest_idx on public.menu_categories (outlet_id, restaurant_id);
create index if not exists menu_items_outlet_rest_idx on public.menu_items (outlet_id, restaurant_id);
create index if not exists menu_items_category_rest_idx on public.menu_items (category_id, restaurant_id);
create index if not exists menu_items_station_rest_idx on public.menu_items (station_id, restaurant_id);
create index if not exists item_variants_item_rest_idx on public.item_variants (menu_item_id, restaurant_id);
create index if not exists addon_groups_outlet_rest_idx on public.addon_groups (outlet_id, restaurant_id);
create index if not exists addon_items_group_rest_idx on public.addon_items (addon_group_id, restaurant_id);
create index if not exists menu_item_addon_groups_item_rest_idx on public.menu_item_addon_groups (menu_item_id, restaurant_id);
create index if not exists menu_item_addon_groups_group_rest_idx on public.menu_item_addon_groups (addon_group_id, restaurant_id);
create index if not exists orders_outlet_rest_idx on public.orders (outlet_id, restaurant_id);
create index if not exists orders_table_rest_idx on public.orders (table_id, restaurant_id);
create index if not exists orders_customer_rest_idx on public.orders (customer_id, restaurant_id);
create index if not exists order_items_outlet_rest_idx on public.order_items (outlet_id, restaurant_id);
create index if not exists order_items_order_rest_idx on public.order_items (order_id, restaurant_id);
create index if not exists kots_outlet_rest_idx on public.kots (outlet_id, restaurant_id);
create index if not exists kots_order_rest_idx on public.kots (order_id, restaurant_id);
create index if not exists kot_items_kot_rest_idx on public.kot_items (kot_id, restaurant_id);
create index if not exists kot_items_order_item_rest_idx on public.kot_items (order_item_id, restaurant_id);
create index if not exists payments_outlet_rest_idx on public.payments (outlet_id, restaurant_id);
create index if not exists payments_order_rest_idx on public.payments (order_id, restaurant_id);

-- 2. Split FOR ALL policies into explicit INSERT / UPDATE / DELETE to avoid overlapping SELECT policies
drop policy if exists "kitchen_stations_manage" on public.kitchen_stations;
create policy "kitchen_stations_insert" on public.kitchen_stations for insert to authenticated
  with check ((select private.is_platform_admin()) or (private.is_restaurant_active(restaurant_id) and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])));
create policy "kitchen_stations_update" on public.kitchen_stations for update to authenticated
  using ((select private.is_platform_admin()) or (private.is_restaurant_active(restaurant_id) and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])))
  with check ((select private.is_platform_admin()) or (private.is_restaurant_active(restaurant_id) and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])));
create policy "kitchen_stations_delete" on public.kitchen_stations for delete to authenticated
  using ((select private.is_platform_admin()) or (private.is_restaurant_active(restaurant_id) and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])));

drop policy if exists "dining_areas_manage" on public.dining_areas;
create policy "dining_areas_insert" on public.dining_areas for insert to authenticated
  with check ((select private.is_platform_admin()) or (private.is_restaurant_active(restaurant_id) and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])));
create policy "dining_areas_update" on public.dining_areas for update to authenticated
  using ((select private.is_platform_admin()) or (private.is_restaurant_active(restaurant_id) and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])))
  with check ((select private.is_platform_admin()) or (private.is_restaurant_active(restaurant_id) and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])));
create policy "dining_areas_delete" on public.dining_areas for delete to authenticated
  using ((select private.is_platform_admin()) or (private.is_restaurant_active(restaurant_id) and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])));

drop policy if exists "menu_categories_manage" on public.menu_categories;
create policy "menu_categories_insert" on public.menu_categories for insert to authenticated
  with check ((select private.is_platform_admin()) or (private.is_restaurant_active(restaurant_id) and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])));
create policy "menu_categories_update" on public.menu_categories for update to authenticated
  using ((select private.is_platform_admin()) or (private.is_restaurant_active(restaurant_id) and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])))
  with check ((select private.is_platform_admin()) or (private.is_restaurant_active(restaurant_id) and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])));
create policy "menu_categories_delete" on public.menu_categories for delete to authenticated
  using ((select private.is_platform_admin()) or (private.is_restaurant_active(restaurant_id) and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])));

drop policy if exists "menu_items_manage" on public.menu_items;
create policy "menu_items_insert" on public.menu_items for insert to authenticated
  with check ((select private.is_platform_admin()) or (private.is_restaurant_active(restaurant_id) and private.has_staff_role(restaurant_id, array['owner', 'manager', 'cashier']::public.staff_role[])));
create policy "menu_items_update" on public.menu_items for update to authenticated
  using ((select private.is_platform_admin()) or (private.is_restaurant_active(restaurant_id) and private.has_staff_role(restaurant_id, array['owner', 'manager', 'cashier']::public.staff_role[])))
  with check ((select private.is_platform_admin()) or (private.is_restaurant_active(restaurant_id) and private.has_staff_role(restaurant_id, array['owner', 'manager', 'cashier']::public.staff_role[])));
create policy "menu_items_delete" on public.menu_items for delete to authenticated
  using ((select private.is_platform_admin()) or (private.is_restaurant_active(restaurant_id) and private.has_staff_role(restaurant_id, array['owner', 'manager', 'cashier']::public.staff_role[])));

drop policy if exists "item_variants_manage" on public.item_variants;
create policy "item_variants_insert" on public.item_variants for insert to authenticated
  with check ((select private.is_platform_admin()) or (private.is_restaurant_active(restaurant_id) and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])));
create policy "item_variants_update" on public.item_variants for update to authenticated
  using ((select private.is_platform_admin()) or (private.is_restaurant_active(restaurant_id) and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])))
  with check ((select private.is_platform_admin()) or (private.is_restaurant_active(restaurant_id) and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])));
create policy "item_variants_delete" on public.item_variants for delete to authenticated
  using ((select private.is_platform_admin()) or (private.is_restaurant_active(restaurant_id) and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])));

drop policy if exists "addon_groups_manage" on public.addon_groups;
create policy "addon_groups_insert" on public.addon_groups for insert to authenticated
  with check ((select private.is_platform_admin()) or (private.is_restaurant_active(restaurant_id) and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])));
create policy "addon_groups_update" on public.addon_groups for update to authenticated
  using ((select private.is_platform_admin()) or (private.is_restaurant_active(restaurant_id) and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])))
  with check ((select private.is_platform_admin()) or (private.is_restaurant_active(restaurant_id) and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])));
create policy "addon_groups_delete" on public.addon_groups for delete to authenticated
  using ((select private.is_platform_admin()) or (private.is_restaurant_active(restaurant_id) and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])));

drop policy if exists "addon_items_manage" on public.addon_items;
create policy "addon_items_insert" on public.addon_items for insert to authenticated
  with check ((select private.is_platform_admin()) or (private.is_restaurant_active(restaurant_id) and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])));
create policy "addon_items_update" on public.addon_items for update to authenticated
  using ((select private.is_platform_admin()) or (private.is_restaurant_active(restaurant_id) and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])))
  with check ((select private.is_platform_admin()) or (private.is_restaurant_active(restaurant_id) and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])));
create policy "addon_items_delete" on public.addon_items for delete to authenticated
  using ((select private.is_platform_admin()) or (private.is_restaurant_active(restaurant_id) and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])));

drop policy if exists "menu_item_addon_groups_manage" on public.menu_item_addon_groups;
create policy "menu_item_addon_groups_insert" on public.menu_item_addon_groups for insert to authenticated
  with check ((select private.is_platform_admin()) or (private.is_restaurant_active(restaurant_id) and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])));
create policy "menu_item_addon_groups_update" on public.menu_item_addon_groups for update to authenticated
  using ((select private.is_platform_admin()) or (private.is_restaurant_active(restaurant_id) and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])))
  with check ((select private.is_platform_admin()) or (private.is_restaurant_active(restaurant_id) and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])));
create policy "menu_item_addon_groups_delete" on public.menu_item_addon_groups for delete to authenticated
  using ((select private.is_platform_admin()) or (private.is_restaurant_active(restaurant_id) and private.has_staff_role(restaurant_id, array['owner', 'manager']::public.staff_role[])));
