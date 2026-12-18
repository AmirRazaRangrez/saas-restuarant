-- Migration 1: Extensions, Private Schema, Enums, and Shared Triggers
-- Compatible with PostgreSQL 17 / Supabase 2026

create extension if not exists pgcrypto with schema extensions;

-- Private schema for SECURITY DEFINER helper functions (never exposed via PostgREST)
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

-- Subscription plans
create type public.plan_tier as enum (
  'pos_only',        -- Plan 1: POS billing, tables, menu, KOT print, reports
  'pos_waiter_kds'   -- Plan 2: Everything in Plan 1 + Waiter Panel + Live KDS
);

-- Tenant service lifecycle (used for SaaS admin kill-switch)
create type public.subscription_status as enum (
  'trial',
  'active',
  'suspended',
  'cancelled'
);

-- Restaurant staff roles
create type public.staff_role as enum (
  'owner',
  'manager',
  'cashier',
  'waiter',
  'kitchen'
);

-- Order and kitchen lifecycle enums
create type public.order_type as enum (
  'dine_in',
  'takeaway',
  'delivery'
);

create type public.order_status as enum (
  'open',
  'kot_printed',
  'billed',
  'settled',
  'cancelled',
  'hold'
);

create type public.kot_status as enum (
  'pending',
  'preparing',
  'ready',
  'served',
  'cancelled'
);

create type public.table_status as enum (
  'vacant',
  'running',
  'printed',
  'reserved'
);

create type public.food_type as enum (
  'veg',
  'non_veg',
  'egg',
  'beverage'
);

create type public.payment_method as enum (
  'cash',
  'upi',
  'card',
  'split',
  'due'
);

-- Generic updated_at trigger function
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
