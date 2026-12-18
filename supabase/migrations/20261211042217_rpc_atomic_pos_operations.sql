-- Migration 6: Atomic POS Billing, KOT Generation, Table Transfer, and KDS RPC Functions

create or replace function public.get_financial_year(p_ts timestamptz default now())
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when extract(month from (p_ts at time zone 'Asia/Kolkata')) >= 4 then
      to_char(p_ts at time zone 'Asia/Kolkata', 'YYYY') || '-' ||
      lpad(((extract(year from (p_ts at time zone 'Asia/Kolkata'))::int + 1) % 100)::text, 2, '0')
    else
      (extract(year from (p_ts at time zone 'Asia/Kolkata'))::int - 1)::text || '-' ||
      lpad((extract(year from (p_ts at time zone 'Asia/Kolkata'))::int % 100)::text, 2, '0')
  end;
$$;

create or replace function public.recalculate_order_totals(p_order_id bigint)
returns public.orders
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_order public.orders;
  v_outlet public.outlets;
  v_raw_subtotal numeric(12,2) := 0;
  v_discount_amount numeric(12,2) := 0;
  v_taxable_total numeric(12,2) := 0;
  v_total_tax numeric(12,2) := 0;
  v_gross_before_round numeric(12,2) := 0;
  v_rounded_total numeric(12,2) := 0;
  v_round_off numeric(6,2) := 0;
begin
  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Order % not found', p_order_id;
  end if;

  select * into v_outlet
  from public.outlets
  where id = v_order.outlet_id;

  select
    coalesce(sum((oi.unit_price + oi.addons_total) * oi.quantity), 0)::numeric(12,2)
  into v_raw_subtotal
  from public.order_items oi
  where oi.order_id = p_order_id
    and oi.is_cancelled = false;

  if v_order.discount_percent > 0 then
    v_discount_amount := round((v_raw_subtotal * v_order.discount_percent) / 100.0, 2);
  else
    v_discount_amount := least(coalesce(v_order.discount_amount, 0), v_raw_subtotal);
  end if;

  -- Compute item-level GST proportional to discount
  with item_calc as (
    select
      oi.id,
      ((oi.unit_price + oi.addons_total) * oi.quantity) as line_gross,
      oi.tax_rate
    from public.order_items oi
    where oi.order_id = p_order_id
      and oi.is_cancelled = false
  )
  select
    coalesce(
      sum(
        case
          when v_raw_subtotal = 0 then 0
          when v_outlet.tax_inclusive then
            round(
              (ic.line_gross - (ic.line_gross / v_raw_subtotal * v_discount_amount))
              - ((ic.line_gross - (ic.line_gross / v_raw_subtotal * v_discount_amount)) / (1.0 + ic.tax_rate / 100.0)),
              2
            )
          else
            round(
              (ic.line_gross - (ic.line_gross / v_raw_subtotal * v_discount_amount)) * (ic.tax_rate / 100.0),
              2
            )
        end
      ),
      0
    )::numeric(12,2)
  into v_total_tax
  from item_calc ic;

  if v_outlet.tax_inclusive then
    v_taxable_total := greatest(v_raw_subtotal - v_discount_amount - v_total_tax, 0);
    v_gross_before_round := greatest(v_raw_subtotal - v_discount_amount, 0)
      + coalesce(v_order.packaging_charge, 0)
      + coalesce(v_order.service_charge, 0);
  else
    v_taxable_total := greatest(v_raw_subtotal - v_discount_amount, 0);
    v_gross_before_round := v_taxable_total
      + v_total_tax
      + coalesce(v_order.packaging_charge, 0)
      + coalesce(v_order.service_charge, 0);
  end if;

  v_rounded_total := round(v_gross_before_round, 0);
  v_round_off := (v_rounded_total - v_gross_before_round)::numeric(6,2);

  update public.orders
  set
    subtotal = v_raw_subtotal,
    discount_amount = v_discount_amount,
    cgst_amount = round(v_total_tax / 2.0, 2),
    sgst_amount = (v_total_tax - round(v_total_tax / 2.0, 2)),
    round_off = v_round_off,
    grand_total = v_rounded_total
  where id = p_order_id
  returning * into v_order;

  return v_order;
end;
$$;

create or replace function public.save_order_and_kot(
  p_outlet_id bigint,
  p_order_id bigint default null,
  p_order_type public.order_type default 'dine_in',
  p_table_id bigint default null,
  p_pax integer default 1,
  p_customer_name text default null,
  p_customer_phone text default null,
  p_delivery_address text default null,
  p_discount_percent numeric default 0,
  p_discount_amount numeric default 0,
  p_packaging_charge numeric default 0,
  p_service_charge numeric default 0,
  p_notes text default null,
  p_items jsonb default '[]'::jsonb,
  p_send_kot boolean default true,
  p_is_hold boolean default false,
  p_acting_staff_id bigint default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_outlet public.outlets;
  v_staff public.restaurant_staff;
  v_order public.orders;
  v_table public.dining_tables;
  v_default_station_id bigint;
  v_item jsonb;
  v_menu_item public.menu_items;
  v_variant public.item_variants;
  v_addon jsonb;
  v_addon_row public.addon_items;
  v_addons_json jsonb;
  v_addons_summary text;
  v_addons_total numeric(10,2);
  v_unit_price numeric(10,2);
  v_qty integer;
  v_station_id bigint;
  v_order_item_id bigint;
  v_kot_num integer;
  v_kot_id bigint;
  v_station_rec record;
  v_kot_item_rec record;
  v_created_kots jsonb := '[]'::jsonb;
  v_table_label text := null;
  v_order_num text;
  v_tax_amt numeric(10,2);
  v_line_total numeric(12,2);
  v_status public.order_status;
begin
  select * into v_outlet
  from public.outlets
  where id = p_outlet_id and is_active = true;

  if not found then
    raise exception 'Outlet % not found or inactive', p_outlet_id;
  end if;

  if not private.can_access_pos_ops(v_outlet.restaurant_id) then
    raise exception 'Access denied or restaurant subscription is inactive';
  end if;

  if p_acting_staff_id is not null then
    select * into v_staff
    from public.restaurant_staff
    where id = p_acting_staff_id
      and restaurant_id = v_outlet.restaurant_id
      and is_active = true;
  else
    select * into v_staff
    from public.restaurant_staff
    where user_id = (select auth.uid())
      and restaurant_id = v_outlet.restaurant_id
      and is_active = true;
  end if;

  if v_staff.id is not null and v_staff.role = 'waiter' and not private.has_waiter_kds_plan(v_outlet.restaurant_id) then
    raise exception 'Waiter panel requires Plan 2 (POS + Waiter + KDS)';
  end if;

  select id into v_default_station_id
  from public.kitchen_stations
  where outlet_id = p_outlet_id and is_active = true
  order by sort_order asc, id asc
  limit 1;

  if p_table_id is not null then
    select * into v_table
    from public.dining_tables
    where id = p_table_id and outlet_id = p_outlet_id
    for update;

    if not found then
      raise exception 'Table % not found for outlet %', p_table_id, p_outlet_id;
    end if;

    v_table_label := v_table.table_number;
  end if;

  -- Create or load order
  if p_order_id is null then
    v_order_num := 'ORD-' || to_char(now() at time zone 'Asia/Kolkata', 'YYMMDD') || '-' ||
      lpad((floor(random() * 9000 + 1000))::int::text, 4, '0');

    v_status := case
      when p_is_hold then 'hold'::public.order_status
      when p_send_kot then 'kot_printed'::public.order_status
      else 'open'::public.order_status
    end;

    insert into public.orders (
      restaurant_id, outlet_id, table_id, waiter_id, cashier_id,
      order_number, order_type, status, pax,
      customer_name, customer_phone, delivery_address,
      discount_percent, discount_amount, packaging_charge, service_charge, notes
    ) values (
      v_outlet.restaurant_id,
      p_outlet_id,
      p_table_id,
      case when v_staff.role = 'waiter' then v_staff.id else null end,
      case when v_staff.role in ('owner', 'manager', 'cashier') then v_staff.id else null end,
      v_order_num,
      p_order_type,
      v_status,
      greatest(coalesce(p_pax, 1), 1),
      nullif(trim(coalesce(p_customer_name, '')), ''),
      nullif(trim(coalesce(p_customer_phone, '')), ''),
      nullif(trim(coalesce(p_delivery_address, '')), ''),
      coalesce(p_discount_percent, 0),
      coalesce(p_discount_amount, 0),
      coalesce(p_packaging_charge, 0),
      coalesce(p_service_charge, 0),
      nullif(trim(coalesce(p_notes, '')), '')
    )
    returning * into v_order;
  else
    select * into v_order
    from public.orders
    where id = p_order_id and outlet_id = p_outlet_id
    for update;

    if not found then
      raise exception 'Order % not found', p_order_id;
    end if;

    if v_order.status in ('settled', 'cancelled') then
      raise exception 'Cannot modify % order %', v_order.status, p_order_id;
    end if;

    update public.orders
    set
      order_type = coalesce(p_order_type, order_type),
      table_id = coalesce(p_table_id, table_id),
      pax = greatest(coalesce(p_pax, pax), 1),
      customer_name = coalesce(nullif(trim(coalesce(p_customer_name, '')), ''), customer_name),
      customer_phone = coalesce(nullif(trim(coalesce(p_customer_phone, '')), ''), customer_phone),
      delivery_address = coalesce(nullif(trim(coalesce(p_delivery_address, '')), ''), delivery_address),
      discount_percent = coalesce(p_discount_percent, discount_percent),
      discount_amount = coalesce(p_discount_amount, discount_amount),
      packaging_charge = coalesce(p_packaging_charge, packaging_charge),
      service_charge = coalesce(p_service_charge, service_charge),
      notes = coalesce(nullif(trim(coalesce(p_notes, '')), ''), notes),
      status = case
        when p_is_hold then 'hold'::public.order_status
        when p_send_kot and status in ('open', 'hold') then 'kot_printed'::public.order_status
        else status
      end
    where id = p_order_id
    returning * into v_order;
  end if;

  -- Insert new line items passed in p_items
  if p_items is not null and jsonb_typeof(p_items) = 'array' and jsonb_array_length(p_items) > 0 then
    for v_item in select * from jsonb_array_elements(p_items)
    loop
      v_qty := greatest((v_item->>'quantity')::integer, 1);

      select * into v_menu_item
      from public.menu_items
      where id = (v_item->>'menu_item_id')::bigint
        and outlet_id = p_outlet_id;

      if not found then
        raise exception 'Menu item % not found in outlet %', v_item->>'menu_item_id', p_outlet_id;
      end if;

      v_unit_price := v_menu_item.base_price;
      v_variant := null;

      if (v_item->>'variant_id') is not null and (v_item->>'variant_id') <> '' then
        select * into v_variant
        from public.item_variants
        where id = (v_item->>'variant_id')::bigint
          and menu_item_id = v_menu_item.id;

        if found then
          v_unit_price := v_variant.price;
        end if;
      end if;

      v_addons_json := '[]'::jsonb;
      v_addons_total := 0;

      if jsonb_typeof(v_item->'addons') = 'array' then
        for v_addon in select * from jsonb_array_elements(v_item->'addons')
        loop
          select * into v_addon_row
          from public.addon_items
          where id = (v_addon->>'id')::bigint
            and restaurant_id = v_outlet.restaurant_id;

          if found then
            v_addons_total := v_addons_total + v_addon_row.price;
            v_addons_json := v_addons_json || jsonb_build_object(
              'id', v_addon_row.id,
              'name', v_addon_row.name,
              'price', v_addon_row.price
            );
          end if;
        end loop;
      end if;

      v_station_id := coalesce(v_menu_item.station_id, v_default_station_id);
      v_line_total := round((v_unit_price + v_addons_total) * v_qty, 2);
      v_tax_amt := round(v_line_total * (v_menu_item.tax_rate / 100.0), 2);

      insert into public.order_items (
        restaurant_id, outlet_id, order_id, menu_item_id, variant_id, station_id,
        item_name, variant_name, addons_json,
        unit_price, addons_total, quantity, tax_rate, tax_amount, line_total,
        notes, is_kot_sent
      ) values (
        v_outlet.restaurant_id,
        p_outlet_id,
        v_order.id,
        v_menu_item.id,
        v_variant.id,
        v_station_id,
        v_menu_item.name,
        v_variant.name,
        v_addons_json,
        v_unit_price,
        v_addons_total,
        v_qty,
        v_menu_item.tax_rate,
        v_tax_amt,
        v_line_total,
        nullif(trim(coalesce(v_item->>'notes', '')), ''),
        false
      )
      returning id into v_order_item_id;
    end loop;
  end if;

  -- Fire station-wise KOTs for any unsent items when p_send_kot = true
  if p_send_kot and not p_is_hold then
    for v_station_rec in
      select
        coalesce(oi.station_id, v_default_station_id) as station_id,
        coalesce(ks.name, 'Main Kitchen') as station_name
      from public.order_items oi
      left join public.kitchen_stations ks on ks.id = coalesce(oi.station_id, v_default_station_id)
      where oi.order_id = v_order.id
        and oi.is_kot_sent = false
        and oi.is_cancelled = false
      group by 1, 2
    loop
      insert into public.kot_counters (outlet_id, business_date, last_number)
      values (p_outlet_id, (now() at time zone 'Asia/Kolkata')::date, 1)
      on conflict (outlet_id, business_date)
      do update set last_number = public.kot_counters.last_number + 1
      returning last_number into v_kot_num;

      insert into public.kots (
        restaurant_id, outlet_id, order_id, table_id, station_id,
        kot_number, status, station_name, table_label, waiter_name, order_type, notes
      ) values (
        v_outlet.restaurant_id,
        p_outlet_id,
        v_order.id,
        v_order.table_id,
        v_station_rec.station_id,
        v_kot_num,
        'pending',
        v_station_rec.station_name,
        v_table_label,
        v_staff.full_name,
        v_order.order_type,
        v_order.notes
      )
      returning id into v_kot_id;

      for v_kot_item_rec in
        select oi.*
        from public.order_items oi
        where oi.order_id = v_order.id
          and oi.is_kot_sent = false
          and oi.is_cancelled = false
          and coalesce(oi.station_id, v_default_station_id) is not distinct from v_station_rec.station_id
      loop
        select string_agg(a->>'name', ', ')
        into v_addons_summary
        from jsonb_array_elements(v_kot_item_rec.addons_json) a;

        insert into public.kot_items (
          restaurant_id, kot_id, order_item_id, station_id,
          item_name, variant_name, addons_summary, quantity, notes, status
        ) values (
          v_outlet.restaurant_id,
          v_kot_id,
          v_kot_item_rec.id,
          v_kot_item_rec.station_id,
          v_kot_item_rec.item_name,
          v_kot_item_rec.variant_name,
          v_addons_summary,
          v_kot_item_rec.quantity,
          v_kot_item_rec.notes,
          'pending'
        );

        update public.order_items
        set is_kot_sent = true
        where id = v_kot_item_rec.id;
      end loop;

      v_created_kots := v_created_kots || jsonb_build_object('kot_id', v_kot_id, 'kot_number', v_kot_num);
    end loop;
  end if;

  -- Update table status for dine-in running orders
  if v_order.table_id is not null and not p_is_hold then
    update public.dining_tables
    set
      status = 'running'::public.table_status,
      current_order_id = v_order.id,
      assigned_waiter_id = coalesce(v_order.waiter_id, assigned_waiter_id),
      occupied_at = coalesce(occupied_at, now())
    where id = v_order.table_id;
  end if;

  select * into v_order from public.recalculate_order_totals(v_order.id);

  return jsonb_build_object(
    'order', to_jsonb(v_order),
    'created_kots', v_created_kots
  );
end;
$$;

create or replace function public.settle_order_bill(
  p_order_id bigint,
  p_payment_method public.payment_method default 'cash',
  p_paid_amount numeric default null,
  p_reference_no text default null,
  p_split_details jsonb default '[]'::jsonb,
  p_mark_printed_only boolean default false,
  p_acting_staff_id bigint default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_order public.orders;
  v_outlet public.outlets;
  v_fy text;
  v_inv_seq integer;
  v_inv_no text;
  v_payment public.payments;
  v_staff_id bigint;
  v_amount numeric(12,2);
begin
  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Order % not found', p_order_id;
  end if;

  if not private.is_restaurant_active(v_order.restaurant_id) then
    raise exception 'Restaurant subscription is suspended or inactive';
  end if;

  if not private.has_staff_role(v_order.restaurant_id, array['owner', 'manager', 'cashier']::public.staff_role[]) then
    raise exception 'Only Cashier, Manager, or Owner can print bills or settle orders';
  end if;

  if v_order.status = 'cancelled' then
    raise exception 'Cannot settle a cancelled order';
  end if;

  select * into v_order from public.recalculate_order_totals(p_order_id);
  select * into v_outlet from public.outlets where id = v_order.outlet_id;

  if p_acting_staff_id is not null then
    v_staff_id := p_acting_staff_id;
  else
    select id into v_staff_id
    from public.restaurant_staff
    where user_id = (select auth.uid()) and restaurant_id = v_order.restaurant_id
    limit 1;
  end if;

  -- Generate sequential GST invoice number once per order
  v_inv_no := v_order.invoice_number;
  if v_inv_no is null then
    v_fy := public.get_financial_year(now());
    insert into public.invoice_counters (outlet_id, financial_year, last_number)
    values (v_outlet.id, v_fy, 1)
    on conflict (outlet_id, financial_year)
    do update set last_number = public.invoice_counters.last_number + 1
    returning last_number into v_inv_seq;

    v_inv_no := v_outlet.invoice_prefix || '-' || v_fy || '-' || lpad(v_inv_seq::text, 4, '0');
  end if;

  if p_mark_printed_only then
    update public.orders
    set
      invoice_number = v_inv_no,
      status = case when status = 'settled' then 'settled'::public.order_status else 'billed'::public.order_status end,
      cashier_id = coalesce(cashier_id, v_staff_id)
    where id = p_order_id
    returning * into v_order;

    if v_order.table_id is not null and v_order.status <> 'settled' then
      update public.dining_tables
      set status = 'printed'
      where id = v_order.table_id;
    end if;

    return jsonb_build_object(
      'order', to_jsonb(v_order),
      'payment', null
    );
  end if;

  if v_order.status = 'settled' then
    raise exception 'Order % is already settled', p_order_id;
  end if;

  v_amount := coalesce(p_paid_amount, v_order.grand_total);

  insert into public.payments (
    restaurant_id, outlet_id, order_id, method, amount, reference_no, split_details_json, collected_by
  ) values (
    v_order.restaurant_id,
    v_order.outlet_id,
    v_order.id,
    p_payment_method,
    v_amount,
    nullif(trim(coalesce(p_reference_no, '')), ''),
    coalesce(p_split_details, '[]'::jsonb),
    v_staff_id
  )
  returning * into v_payment;

  update public.orders
  set
    invoice_number = v_inv_no,
    status = 'settled',
    cashier_id = coalesce(cashier_id, v_staff_id),
    settled_at = now()
  where id = p_order_id
  returning * into v_order;

  if v_order.table_id is not null then
    update public.dining_tables
    set
      status = 'vacant',
      current_order_id = null,
      assigned_waiter_id = null,
      occupied_at = null
    where id = v_order.table_id;
  end if;

  -- Upsert customer CRM stats when phone is provided
  if v_order.customer_phone is not null and length(trim(v_order.customer_phone)) >= 6 then
    insert into public.customers (restaurant_id, name, phone, address, total_visits, total_spent)
    values (
      v_order.restaurant_id,
      coalesce(nullif(trim(coalesce(v_order.customer_name, '')), ''), 'Guest'),
      trim(v_order.customer_phone),
      v_order.delivery_address,
      1,
      v_order.grand_total
    )
    on conflict (restaurant_id, phone)
    do update set
      name = coalesce(nullif(excluded.name, 'Guest'), public.customers.name),
      address = coalesce(excluded.address, public.customers.address),
      total_visits = public.customers.total_visits + 1,
      total_spent = public.customers.total_spent + excluded.total_spent;
  end if;

  return jsonb_build_object(
    'order', to_jsonb(v_order),
    'payment', to_jsonb(v_payment)
  );
end;
$$;

create or replace function public.update_kot_status(
  p_kot_id bigint,
  p_status public.kot_status
)
returns public.kots
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_kot public.kots;
begin
  select * into v_kot
  from public.kots
  where id = p_kot_id
  for update;

  if not found then
    raise exception 'KOT % not found', p_kot_id;
  end if;

  if not private.can_access_pos_ops(v_kot.restaurant_id) then
    raise exception 'Access denied or restaurant subscription inactive';
  end if;

  if p_status in ('preparing', 'ready', 'served')
     and not private.has_waiter_kds_plan(v_kot.restaurant_id)
     and not private.has_staff_role(v_kot.restaurant_id, array['owner', 'manager', 'cashier']::public.staff_role[]) then
    raise exception 'KDS updates require Plan 2 (POS + Waiter + KDS)';
  end if;

  update public.kots
  set
    status = p_status,
    started_at = case when p_status = 'preparing' then coalesce(started_at, now()) else started_at end,
    ready_at = case when p_status = 'ready' then coalesce(ready_at, now()) else ready_at end,
    served_at = case when p_status = 'served' then coalesce(served_at, now()) else served_at end
  where id = p_kot_id
  returning * into v_kot;

  update public.kot_items
  set status = p_status
  where kot_id = p_kot_id
    and status <> 'cancelled';

  return v_kot;
end;
$$;

create or replace function public.transfer_dining_table(
  p_from_table_id bigint,
  p_to_table_id bigint
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_from public.dining_tables;
  v_to public.dining_tables;
begin
  if p_from_table_id = p_to_table_id then
    raise exception 'Source and target tables cannot be the same';
  end if;

  select * into v_from from public.dining_tables where id = p_from_table_id for update;
  select * into v_to from public.dining_tables where id = p_to_table_id for update;

  if not found or v_from.id is null or v_to.id is null then
    raise exception 'Table not found';
  end if;

  if v_from.outlet_id <> v_to.outlet_id then
    raise exception 'Cannot transfer tables across different outlets';
  end if;

  if not private.can_access_pos_ops(v_from.restaurant_id) then
    raise exception 'Access denied or restaurant suspended';
  end if;

  if v_from.current_order_id is null then
    raise exception 'Source table has no active running order';
  end if;

  if v_to.status <> 'vacant' or v_to.current_order_id is not null then
    raise exception 'Target table % is currently occupied', v_to.table_number;
  end if;

  update public.orders
  set table_id = v_to.id
  where id = v_from.current_order_id;

  update public.kots
  set table_id = v_to.id,
      table_label = v_to.table_number
  where order_id = v_from.current_order_id;

  update public.dining_tables
  set
    status = v_from.status,
    current_order_id = v_from.current_order_id,
    assigned_waiter_id = v_from.assigned_waiter_id,
    occupied_at = v_from.occupied_at
  where id = v_to.id;

  update public.dining_tables
  set
    status = 'vacant',
    current_order_id = null,
    assigned_waiter_id = null,
    occupied_at = null
  where id = v_from.id;

  return jsonb_build_object(
    'from_table_id', v_from.id,
    'to_table_id', v_to.id,
    'order_id', v_from.current_order_id
  );
end;
$$;

revoke all on function public.get_financial_year(timestamptz) from public, anon;
revoke all on function public.recalculate_order_totals(bigint) from public, anon;
revoke all on function public.save_order_and_kot(bigint, bigint, public.order_type, bigint, integer, text, text, text, numeric, numeric, numeric, numeric, text, jsonb, boolean, boolean, bigint) from public, anon;
revoke all on function public.settle_order_bill(bigint, public.payment_method, numeric, text, jsonb, boolean, bigint) from public, anon;
revoke all on function public.update_kot_status(bigint, public.kot_status) from public, anon;
revoke all on function public.transfer_dining_table(bigint, bigint) from public, anon;

grant execute on function public.get_financial_year(timestamptz) to authenticated, service_role;
grant execute on function public.recalculate_order_totals(bigint) to authenticated, service_role;
grant execute on function public.save_order_and_kot(bigint, bigint, public.order_type, bigint, integer, text, text, text, numeric, numeric, numeric, numeric, text, jsonb, boolean, boolean, bigint) to authenticated, service_role;
grant execute on function public.settle_order_bill(bigint, public.payment_method, numeric, text, jsonb, boolean, bigint) to authenticated, service_role;
grant execute on function public.update_kot_status(bigint, public.kot_status) to authenticated, service_role;
grant execute on function public.transfer_dining_table(bigint, bigint) to authenticated, service_role;

create or replace function public.update_order_item_qty(
  p_order_item_id bigint,
  p_quantity integer default null,
  p_cancel boolean default false
)
returns public.orders
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_item public.order_items;
  v_order public.orders;
begin
  select * into v_item
  from public.order_items
  where id = p_order_item_id
  for update;

  if not found then
    raise exception 'Order item % not found', p_order_item_id;
  end if;

  if not private.can_access_pos_ops(v_item.restaurant_id) then
    raise exception 'Access denied or restaurant suspended';
  end if;

  select * into v_order
  from public.orders
  where id = v_item.order_id
  for update;

  if v_order.status in ('settled', 'cancelled') then
    raise exception 'Cannot modify % order', v_order.status;
  end if;

  if p_cancel or (p_quantity is not null and p_quantity <= 0) then
    update public.order_items
    set is_cancelled = true
    where id = p_order_item_id;

    update public.kot_items
    set status = 'cancelled'
    where order_item_id = p_order_item_id;
  elsif p_quantity is not null then
    update public.order_items
    set
      quantity = p_quantity,
      line_total = round((unit_price + addons_total) * p_quantity, 2),
      tax_amount = round(((unit_price + addons_total) * p_quantity) * (tax_rate / 100.0), 2)
    where id = p_order_item_id;

    update public.kot_items
    set quantity = p_quantity
    where order_item_id = p_order_item_id
      and status <> 'cancelled';
  end if;

  select * into v_order from public.recalculate_order_totals(v_item.order_id);
  return v_order;
end;
$$;

create or replace function public.cancel_order(
  p_order_id bigint,
  p_reason text default null
)
returns public.orders
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_order public.orders;
begin
  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Order % not found', p_order_id;
  end if;

  if not private.is_restaurant_active(v_order.restaurant_id) then
    raise exception 'Restaurant subscription is suspended';
  end if;

  if not private.has_staff_role(v_order.restaurant_id, array['owner', 'manager', 'cashier']::public.staff_role[]) then
    raise exception 'Only Cashier, Manager, or Owner can cancel orders';
  end if;

  if v_order.status = 'settled' then
    raise exception 'Cannot cancel a settled order';
  end if;

  update public.orders
  set
    status = 'cancelled',
    cancel_reason = nullif(trim(coalesce(p_reason, '')), '')
  where id = p_order_id
  returning * into v_order;

  update public.order_items
  set is_cancelled = true
  where order_id = p_order_id;

  update public.kots
  set status = 'cancelled'
  where order_id = p_order_id
    and status not in ('served', 'cancelled');

  update public.kot_items
  set status = 'cancelled'
  where kot_id in (select id from public.kots where order_id = p_order_id)
    and status not in ('served', 'cancelled');

  if v_order.table_id is not null then
    update public.dining_tables
    set
      status = 'vacant',
      current_order_id = null,
      assigned_waiter_id = null,
      occupied_at = null
    where id = v_order.table_id
      and current_order_id = v_order.id;
  end if;

  return v_order;
end;
$$;

revoke all on function public.update_order_item_qty(bigint, integer, boolean) from public, anon;
revoke all on function public.cancel_order(bigint, text) from public, anon;
grant execute on function public.update_order_item_qty(bigint, integer, boolean) to authenticated, service_role;
grant execute on function public.cancel_order(bigint, text) to authenticated, service_role;
