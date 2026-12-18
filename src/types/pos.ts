export type PlanTier = 'pos_only' | 'pos_waiter_kds';

export type SubscriptionStatus = 'trial' | 'active' | 'suspended' | 'cancelled';

export type StaffRole = 'owner' | 'manager' | 'cashier' | 'waiter' | 'kitchen';

export type OrderType = 'dine_in' | 'takeaway' | 'delivery';

export type OrderStatus =
  | 'open'
  | 'kot_printed'
  | 'billed'
  | 'settled'
  | 'cancelled'
  | 'hold';

export type KotStatus = 'pending' | 'preparing' | 'ready' | 'served' | 'cancelled';

export type TableStatus = 'vacant' | 'running' | 'printed' | 'reserved';

export type FoodType = 'veg' | 'non_veg' | 'egg' | 'beverage';

export type PaymentMethod = 'cash' | 'upi' | 'card' | 'split' | 'due';

export interface PlatformAdmin {
  user_id: string;
  email: string;
  full_name: string;
  created_at: string;
}

export interface Restaurant {
  id: number;
  code: string;
  name: string;
  slug: string;
  owner_name: string;
  owner_email: string;
  owner_phone: string | null;
  plan_tier: PlanTier;
  subscription_status: SubscriptionStatus;
  service_stopped_reason: string | null;
  stopped_at: string | null;
  plan_expires_at: string | null;
  monthly_price: number;
  created_at: string;
  updated_at: string;
}

export interface Outlet {
  id: number;
  restaurant_id: number;
  name: string;
  code: string;
  address: string | null;
  city: string | null;
  state: string | null;
  phone: string | null;
  gstin: string | null;
  fssai_no: string | null;
  invoice_prefix: string;
  currency_symbol: string;
  default_tax_rate: number;
  tax_inclusive: boolean;
  receipt_footer: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface RestaurantStaff {
  id: number;
  restaurant_id: number;
  outlet_id: number;
  user_id: string | null;
  full_name: string;
  email: string | null;
  phone: string | null;
  role: StaffRole;
  pin_code: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ServiceAuditLog {
  id: number;
  restaurant_id: number;
  actor_user_id: string | null;
  action: string;
  previous_status: SubscriptionStatus | null;
  new_status: SubscriptionStatus | null;
  previous_plan: PlanTier | null;
  new_plan: PlanTier | null;
  reason: string | null;
  created_at: string;
}

export interface PosTerminal {
  id: number;
  restaurant_id: number;
  outlet_id: number;
  staff_id: number | null;
  device_id: string;
  terminal_name: string;
  machine_hostname: string | null;
  os_platform: string | null;
  app_version: string | null;
  bound_email: string;
  is_active: boolean;
  revoked_reason: string | null;
  last_seen_at: string;
  created_at: string;
}

export interface KitchenStation {
  id: number;
  restaurant_id: number;
  outlet_id: number;
  name: string;
  code: string;
  printer_name: string | null;
  sort_order: number;
  is_active: boolean;
}

export interface DiningArea {
  id: number;
  restaurant_id: number;
  outlet_id: number;
  name: string;
  sort_order: number;
  is_active: boolean;
}

export interface DiningTable {
  id: number;
  restaurant_id: number;
  outlet_id: number;
  area_id: number;
  table_number: string;
  capacity: number;
  status: TableStatus;
  current_order_id: number | null;
  assigned_waiter_id: number | null;
  occupied_at: string | null;
  sort_order: number;
  is_active: boolean;
}

export interface MenuCategory {
  id: number;
  restaurant_id: number;
  outlet_id: number;
  name: string;
  sort_order: number;
  is_active: boolean;
}

export interface ItemVariant {
  id: number;
  restaurant_id: number;
  menu_item_id: number;
  name: string;
  price: number;
  is_default: boolean;
  is_available: boolean;
  sort_order: number;
}

export interface AddonItem {
  id: number;
  restaurant_id: number;
  addon_group_id: number;
  name: string;
  price: number;
  food_type: FoodType;
  is_available: boolean;
}

export interface AddonGroup {
  id: number;
  restaurant_id: number;
  outlet_id: number;
  name: string;
  min_select: number;
  max_select: number;
  is_active: boolean;
  items?: AddonItem[];
}

export interface MenuItem {
  id: number;
  restaurant_id: number;
  outlet_id: number;
  category_id: number;
  station_id: number | null;
  shortcode: string | null;
  name: string;
  description: string | null;
  food_type: FoodType;
  base_price: number;
  tax_rate: number;
  is_favorite: boolean;
  is_available: boolean;
  has_variants: boolean;
  sort_order: number;
  variants?: ItemVariant[];
  addon_group_ids?: number[];
}

export interface SelectedAddon {
  id: number;
  name: string;
  price: number;
}

export interface OrderItem {
  id: number;
  restaurant_id: number;
  outlet_id: number;
  order_id: number;
  menu_item_id: number | null;
  variant_id: number | null;
  station_id: number | null;
  item_name: string;
  variant_name: string | null;
  addons_json: SelectedAddon[];
  unit_price: number;
  addons_total: number;
  quantity: number;
  tax_rate: number;
  tax_amount: number;
  line_total: number;
  notes: string | null;
  is_kot_sent: boolean;
  is_cancelled: boolean;
}

export interface Order {
  id: number;
  restaurant_id: number;
  outlet_id: number;
  table_id: number | null;
  customer_id: number | null;
  waiter_id: number | null;
  cashier_id: number | null;
  order_number: string;
  invoice_number: string | null;
  order_type: OrderType;
  status: OrderStatus;
  pax: number;
  customer_name: string | null;
  customer_phone: string | null;
  delivery_address: string | null;
  subtotal: number;
  discount_percent: number;
  discount_amount: number;
  packaging_charge: number;
  service_charge: number;
  cgst_amount: number;
  sgst_amount: number;
  round_off: number;
  grand_total: number;
  notes: string | null;
  cancel_reason: string | null;
  settled_at: string | null;
  created_at: string;
  updated_at: string;
  items?: OrderItem[];
}

export interface KotItem {
  id: number;
  restaurant_id: number;
  kot_id: number;
  order_item_id: number | null;
  station_id: number | null;
  item_name: string;
  variant_name: string | null;
  addons_summary: string | null;
  quantity: number;
  notes: string | null;
  status: KotStatus;
  created_at: string;
}

export interface Kot {
  id: number;
  restaurant_id: number;
  outlet_id: number;
  order_id: number;
  table_id: number | null;
  station_id: number | null;
  kot_number: number;
  status: KotStatus;
  station_name: string;
  table_label: string | null;
  waiter_name: string | null;
  order_type: OrderType;
  notes: string | null;
  started_at: string | null;
  ready_at: string | null;
  served_at: string | null;
  created_at: string;
  updated_at: string;
  items?: KotItem[];
}

export interface Payment {
  id: number;
  restaurant_id: number;
  outlet_id: number;
  order_id: number;
  method: PaymentMethod;
  amount: number;
  reference_no: string | null;
  split_details_json: Array<{ method: string; amount: number }>;
  collected_by: number | null;
  created_at: string;
}

export interface SessionContext {
  userId: string;
  email: string;
  isPlatformAdmin: boolean;
  platformAdmin: PlatformAdmin | null;
  staff: RestaurantStaff | null;
  restaurant: Restaurant | null;
  outlet: Outlet | null;
  isServiceActive: boolean;
  hasWaiterKdsPlan: boolean;
  serverNowMs: number;
}

export function isSubscriptionActive(restaurant: Restaurant | null): boolean {
  if (!restaurant) return false;
  if (restaurant.subscription_status !== 'active' && restaurant.subscription_status !== 'trial') {
    return false;
  }
  if (restaurant.plan_expires_at) {
    return new Date(restaurant.plan_expires_at).getTime() > Date.now();
  }
  return true;
}

export const PLAN_LABELS: Record<PlanTier, { title: string; subtitle: string; badge: string }> = {
  pos_only: {
    title: 'Plan 1 · Only POS',
    subtitle: 'Counter Billing, Tables, Menu, KOT Printing & Reports',
    badge: 'POS Only',
  },
  pos_waiter_kds: {
    title: 'Plan 2 · POS + Waiter + KDS',
    subtitle: 'Full POS + Captain Waiter Ordering Panel + Live Kitchen Display',
    badge: 'POS + Waiter + KDS',
  },
};
