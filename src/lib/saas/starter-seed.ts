import type { SupabaseClient } from '@supabase/supabase-js';

export async function seedStarterRestaurantCatalog(
  adminClient: SupabaseClient,
  restaurantId: number,
  outletId: number
) {
  // 1. Kitchen Stations
  const { data: stations, error: stationErr } = await adminClient
    .from('kitchen_stations')
    .insert([
      { restaurant_id: restaurantId, outlet_id: outletId, name: 'Main Kitchen', code: 'KITCHEN', sort_order: 1 },
      { restaurant_id: restaurantId, outlet_id: outletId, name: 'Tandoor', code: 'TANDOOR', sort_order: 2 },
      { restaurant_id: restaurantId, outlet_id: outletId, name: 'Bar & Beverages', code: 'BEV', sort_order: 3 },
      { restaurant_id: restaurantId, outlet_id: outletId, name: 'Desserts', code: 'DESSERT', sort_order: 4 },
    ])
    .select();

  if (stationErr) throw stationErr;

  const stationByCode = new Map<string, number>();
  (stations ?? []).forEach((s) => stationByCode.set(s.code, s.id));
  const kitchenId = stationByCode.get('KITCHEN') ?? null;
  const tandoorId = stationByCode.get('TANDOOR') ?? kitchenId;
  const bevId = stationByCode.get('BEV') ?? kitchenId;
  const dessertId = stationByCode.get('DESSERT') ?? kitchenId;

  // 2. Dining Areas & Tables
  const { data: areas, error: areaErr } = await adminClient
    .from('dining_areas')
    .insert([
      { restaurant_id: restaurantId, outlet_id: outletId, name: 'AC Dining', sort_order: 1 },
      { restaurant_id: restaurantId, outlet_id: outletId, name: 'Non-AC Hall', sort_order: 2 },
      { restaurant_id: restaurantId, outlet_id: outletId, name: 'Garden Patio', sort_order: 3 },
    ])
    .select();

  if (areaErr) throw areaErr;

  const acId = areas?.[0]?.id;
  const nonAcId = areas?.[1]?.id ?? acId;
  const gardenId = areas?.[2]?.id ?? acId;

  if (acId) {
    const { error: tablesErr } = await adminClient.from('dining_tables').insert([
      { restaurant_id: restaurantId, outlet_id: outletId, area_id: acId, table_number: 'T1', capacity: 4, sort_order: 1 },
      { restaurant_id: restaurantId, outlet_id: outletId, area_id: acId, table_number: 'T2', capacity: 4, sort_order: 2 },
      { restaurant_id: restaurantId, outlet_id: outletId, area_id: acId, table_number: 'T3', capacity: 2, sort_order: 3 },
      { restaurant_id: restaurantId, outlet_id: outletId, area_id: acId, table_number: 'T4', capacity: 6, sort_order: 4 },
      { restaurant_id: restaurantId, outlet_id: outletId, area_id: acId, table_number: 'T5', capacity: 4, sort_order: 5 },
      { restaurant_id: restaurantId, outlet_id: outletId, area_id: acId, table_number: 'T6', capacity: 8, sort_order: 6 },
      { restaurant_id: restaurantId, outlet_id: outletId, area_id: nonAcId, table_number: 'N1', capacity: 4, sort_order: 7 },
      { restaurant_id: restaurantId, outlet_id: outletId, area_id: nonAcId, table_number: 'N2', capacity: 4, sort_order: 8 },
      { restaurant_id: restaurantId, outlet_id: outletId, area_id: nonAcId, table_number: 'N3', capacity: 6, sort_order: 9 },
      { restaurant_id: restaurantId, outlet_id: outletId, area_id: gardenId, table_number: 'G1', capacity: 4, sort_order: 10 },
      { restaurant_id: restaurantId, outlet_id: outletId, area_id: gardenId, table_number: 'G2', capacity: 6, sort_order: 11 },
      { restaurant_id: restaurantId, outlet_id: outletId, area_id: gardenId, table_number: 'VIP-1', capacity: 10, sort_order: 12 },
    ]);
    if (tablesErr) throw tablesErr;
  }

  // 3. Menu Categories
  const categoryDefs = [
    { name: 'Starters & Tandoor', sort_order: 1 },
    { name: 'Main Course', sort_order: 2 },
    { name: 'Breads & Roti', sort_order: 3 },
    { name: 'Rice & Biryani', sort_order: 4 },
    { name: 'Beverages', sort_order: 5 },
    { name: 'Desserts', sort_order: 6 },
  ];

  const { data: categories, error: catErr } = await adminClient
    .from('menu_categories')
    .insert(
      categoryDefs.map((c) => ({
        restaurant_id: restaurantId,
        outlet_id: outletId,
        name: c.name,
        sort_order: c.sort_order,
      }))
    )
    .select();

  if (catErr) throw catErr;

  const catMap = new Map<string, number>();
  (categories ?? []).forEach((c) => catMap.set(c.name, c.id));

  // 4. Add-on Groups & Items
  const { data: addonGroups, error: agErr } = await adminClient
    .from('addon_groups')
    .insert([
      { restaurant_id: restaurantId, outlet_id: outletId, name: 'Extras & Toppings', min_select: 0, max_select: 4 },
      { restaurant_id: restaurantId, outlet_id: outletId, name: 'Preparation Preference', min_select: 0, max_select: 2 },
    ])
    .select();

  if (agErr) throw agErr;

  const extrasGroupId = addonGroups?.[0]?.id;
  const prepGroupId = addonGroups?.[1]?.id;

  if (extrasGroupId && prepGroupId) {
    await adminClient.from('addon_items').insert([
      { restaurant_id: restaurantId, addon_group_id: extrasGroupId, name: 'Extra Cheese', price: 45, food_type: 'veg' },
      { restaurant_id: restaurantId, addon_group_id: extrasGroupId, name: 'Extra Butter', price: 30, food_type: 'veg' },
      { restaurant_id: restaurantId, addon_group_id: extrasGroupId, name: 'Roasted Papad', price: 25, food_type: 'veg' },
      { restaurant_id: restaurantId, addon_group_id: extrasGroupId, name: 'Mint Chutney', price: 20, food_type: 'veg' },
      { restaurant_id: restaurantId, addon_group_id: prepGroupId, name: 'Jain (No Onion/Garlic)', price: 0, food_type: 'veg' },
      { restaurant_id: restaurantId, addon_group_id: prepGroupId, name: 'Less Spicy', price: 0, food_type: 'veg' },
      { restaurant_id: restaurantId, addon_group_id: prepGroupId, name: 'Extra Spicy', price: 0, food_type: 'veg' },
    ]);
  }

  // 5. Menu Items
  const menuSeed = [
    { cat: 'Starters & Tandoor', station: tandoorId, code: '101', name: 'Paneer Tikka', type: 'veg', price: 280, fav: true, hasVar: true },
    { cat: 'Starters & Tandoor', station: kitchenId, code: '102', name: 'Crispy Veg Manchurian', type: 'veg', price: 220, fav: true, hasVar: false },
    { cat: 'Starters & Tandoor', station: kitchenId, code: '103', name: 'Hara Bhara Kabab', type: 'veg', price: 210, fav: false, hasVar: false },
    { cat: 'Starters & Tandoor', station: tandoorId, code: '104', name: 'Chicken Tandoori', type: 'non_veg', price: 340, fav: true, hasVar: true },
    { cat: 'Starters & Tandoor', station: kitchenId, code: '105', name: 'Chilli Chicken Dry', type: 'non_veg', price: 290, fav: false, hasVar: false },

    { cat: 'Main Course', station: kitchenId, code: '201', name: 'Paneer Butter Masala', type: 'veg', price: 290, fav: true, hasVar: true },
    { cat: 'Main Course', station: kitchenId, code: '202', name: 'Dal Makhani', type: 'veg', price: 240, fav: true, hasVar: true },
    { cat: 'Main Course', station: kitchenId, code: '203', name: 'Kadai Paneer', type: 'veg', price: 280, fav: false, hasVar: false },
    { cat: 'Main Course', station: kitchenId, code: '204', name: 'Butter Chicken', type: 'non_veg', price: 360, fav: true, hasVar: true },
    { cat: 'Main Course', station: kitchenId, code: '205', name: 'Egg Curry Masala', type: 'egg', price: 230, fav: false, hasVar: false },

    { cat: 'Breads & Roti', station: tandoorId, code: '301', name: 'Butter Naan', type: 'veg', price: 55, fav: true, hasVar: false },
    { cat: 'Breads & Roti', station: tandoorId, code: '302', name: 'Garlic Naan', type: 'veg', price: 70, fav: true, hasVar: false },
    { cat: 'Breads & Roti', station: tandoorId, code: '303', name: 'Tandoori Roti', type: 'veg', price: 35, fav: false, hasVar: false },
    { cat: 'Breads & Roti', station: tandoorId, code: '304', name: 'Laccha Paratha', type: 'veg', price: 65, fav: false, hasVar: false },

    { cat: 'Rice & Biryani', station: kitchenId, code: '401', name: 'Jeera Rice', type: 'veg', price: 160, fav: false, hasVar: false },
    { cat: 'Rice & Biryani', station: kitchenId, code: '402', name: 'Veg Dum Biryani', type: 'veg', price: 260, fav: true, hasVar: true },
    { cat: 'Rice & Biryani', station: kitchenId, code: '403', name: 'Hyderabadi Chicken Biryani', type: 'non_veg', price: 330, fav: true, hasVar: true },

    { cat: 'Beverages', station: bevId, code: '501', name: 'Fresh Lime Soda', type: 'beverage', price: 90, fav: true, hasVar: false },
    { cat: 'Beverages', station: bevId, code: '502', name: 'Mango Lassi', type: 'beverage', price: 130, fav: false, hasVar: false },
    { cat: 'Beverages', station: bevId, code: '503', name: 'Cold Coffee with Ice Cream', type: 'beverage', price: 160, fav: true, hasVar: false },
    { cat: 'Beverages', station: bevId, code: '504', name: 'Masala Chaas', type: 'beverage', price: 70, fav: false, hasVar: false },

    { cat: 'Desserts', station: dessertId, code: '601', name: 'Gulab Jamun (2 Pcs)', type: 'veg', price: 110, fav: true, hasVar: false },
    { cat: 'Desserts', station: dessertId, code: '602', name: 'Sizzling Brownie', type: 'veg', price: 190, fav: false, hasVar: false },
  ];

  const { data: insertedItems, error: itemsErr } = await adminClient
    .from('menu_items')
    .insert(
      menuSeed.map((m, idx) => ({
        restaurant_id: restaurantId,
        outlet_id: outletId,
        category_id: catMap.get(m.cat)!,
        station_id: m.station,
        shortcode: m.code,
        name: m.name,
        food_type: m.type,
        base_price: m.price,
        tax_rate: 5.0,
        is_favorite: m.fav,
        is_available: true,
        has_variants: m.hasVar,
        sort_order: idx + 1,
      }))
    )
    .select();

  if (itemsErr) throw itemsErr;

  // 6. Seed Half / Full variants for items marked has_variants
  const variantRows: Array<{
    restaurant_id: number;
    menu_item_id: number;
    name: string;
    price: number;
    is_default: boolean;
    sort_order: number;
  }> = [];

  const addonLinkRows: Array<{
    restaurant_id: number;
    menu_item_id: number;
    addon_group_id: number;
  }> = [];

  for (const item of insertedItems ?? []) {
    if (item.has_variants) {
      variantRows.push(
        {
          restaurant_id: restaurantId,
          menu_item_id: item.id,
          name: 'Half',
          price: Math.round(Number(item.base_price) * 0.65),
          is_default: false,
          sort_order: 1,
        },
        {
          restaurant_id: restaurantId,
          menu_item_id: item.id,
          name: 'Full',
          price: Number(item.base_price),
          is_default: true,
          sort_order: 2,
        }
      );
    }

    if (extrasGroupId && prepGroupId && item.food_type !== 'beverage') {
      addonLinkRows.push(
        { restaurant_id: restaurantId, menu_item_id: item.id, addon_group_id: extrasGroupId },
        { restaurant_id: restaurantId, menu_item_id: item.id, addon_group_id: prepGroupId }
      );
    }
  }

  if (variantRows.length > 0) {
    await adminClient.from('item_variants').insert(variantRows);
  }
  if (addonLinkRows.length > 0) {
    await adminClient.from('menu_item_addon_groups').insert(addonLinkRows);
  }
}
