/**
 * Curated 50 Indian restaurant demo dishes spanning Departments, Food Types (Veg/Non-Veg/Egg),
 * Single vs Half/Full plate rates, Best Sellers, and KOT print routing.
 */
export const DEMO_50_DISHES = [
  // Starters (8)
  { serial_number: '101', name: 'Paneer Tikka', department: 'Starters', food_type: 'Veg', rate_full: 240, rate_half: 140, is_best_selling: true, print_kot: true },
  { serial_number: '102', name: 'Veg Manchurian Dry', department: 'Starters', food_type: 'Veg', rate_full: 180, rate_half: 110, is_best_selling: false, print_kot: true },
  { serial_number: '103', name: 'Hara Bhara Kabab', department: 'Starters', food_type: 'Veg', rate_full: 190, rate_half: null, is_best_selling: false, print_kot: true },
  { serial_number: '104', name: 'Crispy Chilli Corn', department: 'Starters', food_type: 'Veg', rate_full: 170, rate_half: null, is_best_selling: false, print_kot: true },
  { serial_number: '105', name: 'Chicken Tikka', department: 'Starters', food_type: 'Non-Veg', rate_full: 280, rate_half: 160, is_best_selling: true, print_kot: true },
  { serial_number: '106', name: 'Chicken 65', department: 'Starters', food_type: 'Non-Veg', rate_full: 250, rate_half: null, is_best_selling: false, print_kot: true },
  { serial_number: '107', name: 'Chilli Chicken Dry', department: 'Starters', food_type: 'Non-Veg', rate_full: 240, rate_half: 140, is_best_selling: false, print_kot: true },
  { serial_number: '108', name: 'Masala Egg Pakoda', department: 'Starters', food_type: 'Egg', rate_full: 140, rate_half: null, is_best_selling: false, print_kot: true },

  // Tandoor (6)
  { serial_number: '109', name: 'Paneer Malai Tikka', department: 'Tandoor', food_type: 'Veg', rate_full: 260, rate_half: 150, is_best_selling: false, print_kot: true },
  { serial_number: '110', name: 'Veg Seekh Kabab', department: 'Tandoor', food_type: 'Veg', rate_full: 210, rate_half: null, is_best_selling: false, print_kot: true },
  { serial_number: '111', name: 'Tandoori Chicken', department: 'Tandoor', food_type: 'Non-Veg', rate_full: 440, rate_half: 240, is_best_selling: true, print_kot: true },
  { serial_number: '112', name: 'Chicken Malai Tikka', department: 'Tandoor', food_type: 'Non-Veg', rate_full: 290, rate_half: 165, is_best_selling: false, print_kot: true },
  { serial_number: '113', name: 'Mutton Seekh Kabab', department: 'Tandoor', food_type: 'Non-Veg', rate_full: 340, rate_half: null, is_best_selling: false, print_kot: true },
  { serial_number: '114', name: 'Chicken Tangdi Kabab', department: 'Tandoor', food_type: 'Non-Veg', rate_full: 270, rate_half: 150, is_best_selling: false, print_kot: true },

  // Main Course (12)
  { serial_number: '115', name: 'Paneer Butter Masala', department: 'Main Course', food_type: 'Veg', rate_full: 250, rate_half: 145, is_best_selling: true, print_kot: true },
  { serial_number: '116', name: 'Paneer Tikka Masala', department: 'Main Course', food_type: 'Veg', rate_full: 260, rate_half: 150, is_best_selling: false, print_kot: true },
  { serial_number: '117', name: 'Kadai Paneer', department: 'Main Course', food_type: 'Veg', rate_full: 240, rate_half: 140, is_best_selling: false, print_kot: true },
  { serial_number: '118', name: 'Dal Tadka', department: 'Main Course', food_type: 'Veg', rate_full: 160, rate_half: 95, is_best_selling: true, print_kot: true },
  { serial_number: '119', name: 'Dal Makhani', department: 'Main Course', food_type: 'Veg', rate_full: 210, rate_half: 120, is_best_selling: false, print_kot: true },
  { serial_number: '120', name: 'Mix Veg Curry', department: 'Main Course', food_type: 'Veg', rate_full: 190, rate_half: 110, is_best_selling: false, print_kot: true },
  { serial_number: '121', name: 'Chana Masala', department: 'Main Course', food_type: 'Veg', rate_full: 170, rate_half: null, is_best_selling: false, print_kot: true },
  { serial_number: '122', name: 'Butter Chicken', department: 'Main Course', food_type: 'Non-Veg', rate_full: 320, rate_half: 185, is_best_selling: true, print_kot: true },
  { serial_number: '123', name: 'Chicken Tikka Masala', department: 'Main Course', food_type: 'Non-Veg', rate_full: 300, rate_half: 175, is_best_selling: false, print_kot: true },
  { serial_number: '124', name: 'Kadai Chicken', department: 'Main Course', food_type: 'Non-Veg', rate_full: 290, rate_half: 170, is_best_selling: false, print_kot: true },
  { serial_number: '125', name: 'Mutton Rogan Josh', department: 'Main Course', food_type: 'Non-Veg', rate_full: 380, rate_half: 220, is_best_selling: false, print_kot: true },
  { serial_number: '126', name: 'Egg Masala Curry', department: 'Main Course', food_type: 'Egg', rate_full: 190, rate_half: 110, is_best_selling: false, print_kot: true },

  // Chinese (6)
  { serial_number: '127', name: 'Veg Hakka Noodles', department: 'Chinese', food_type: 'Veg', rate_full: 160, rate_half: 95, is_best_selling: true, print_kot: true },
  { serial_number: '128', name: 'Veg Fried Rice', department: 'Chinese', food_type: 'Veg', rate_full: 160, rate_half: 95, is_best_selling: false, print_kot: true },
  { serial_number: '129', name: 'Paneer Chilli Gravy', department: 'Chinese', food_type: 'Veg', rate_full: 220, rate_half: null, is_best_selling: false, print_kot: true },
  { serial_number: '130', name: 'Chicken Hakka Noodles', department: 'Chinese', food_type: 'Non-Veg', rate_full: 210, rate_half: 120, is_best_selling: false, print_kot: true },
  { serial_number: '131', name: 'Chicken Fried Rice', department: 'Chinese', food_type: 'Non-Veg', rate_full: 210, rate_half: 120, is_best_selling: false, print_kot: true },
  { serial_number: '132', name: 'Egg Fried Rice', department: 'Chinese', food_type: 'Egg', rate_full: 180, rate_half: 105, is_best_selling: false, print_kot: true },

  // Breads (6)
  { serial_number: '133', name: 'Butter Naan', department: 'Breads', food_type: 'Veg', rate_full: 50, rate_half: null, is_best_selling: true, print_kot: true },
  { serial_number: '134', name: 'Garlic Naan', department: 'Breads', food_type: 'Veg', rate_full: 65, rate_half: null, is_best_selling: false, print_kot: true },
  { serial_number: '135', name: 'Plain Naan', department: 'Breads', food_type: 'Veg', rate_full: 40, rate_half: null, is_best_selling: false, print_kot: true },
  { serial_number: '136', name: 'Tandoori Butter Roti', department: 'Breads', food_type: 'Veg', rate_full: 30, rate_half: null, is_best_selling: true, print_kot: true },
  { serial_number: '137', name: 'Laccha Paratha', department: 'Breads', food_type: 'Veg', rate_full: 55, rate_half: null, is_best_selling: false, print_kot: true },
  { serial_number: '138', name: 'Cheese Garlic Naan', department: 'Breads', food_type: 'Veg', rate_full: 95, rate_half: null, is_best_selling: false, print_kot: true },

  // Rice & Biryani (5)
  { serial_number: '139', name: 'Jeera Rice', department: 'Rice & Biryani', food_type: 'Veg', rate_full: 130, rate_half: 80, is_best_selling: false, print_kot: true },
  { serial_number: '140', name: 'Steamed Basmati Rice', department: 'Rice & Biryani', food_type: 'Veg', rate_full: 110, rate_half: null, is_best_selling: false, print_kot: true },
  { serial_number: '141', name: 'Veg Dum Biryani', department: 'Rice & Biryani', food_type: 'Veg', rate_full: 210, rate_half: 130, is_best_selling: false, print_kot: true },
  { serial_number: '142', name: 'Chicken Dum Biryani', department: 'Rice & Biryani', food_type: 'Non-Veg', rate_full: 270, rate_half: 160, is_best_selling: true, print_kot: true },
  { serial_number: '143', name: 'Mutton Dum Biryani', department: 'Rice & Biryani', food_type: 'Non-Veg', rate_full: 350, rate_half: 210, is_best_selling: false, print_kot: true },

  // Beverages (4 - Counter only, no KOT)
  { serial_number: '144', name: 'Mineral Water (1L)', department: 'Beverages', food_type: 'Veg', rate_full: 25, rate_half: null, is_best_selling: false, print_kot: false },
  { serial_number: '145', name: 'Masala Chaas', department: 'Beverages', food_type: 'Veg', rate_full: 50, rate_half: null, is_best_selling: false, print_kot: false },
  { serial_number: '146', name: 'Sweet Punjabi Lassi', department: 'Beverages', food_type: 'Veg', rate_full: 80, rate_half: null, is_best_selling: false, print_kot: false },
  { serial_number: '147', name: 'Fresh Lime Soda', department: 'Beverages', food_type: 'Veg', rate_full: 60, rate_half: null, is_best_selling: false, print_kot: false },

  // Desserts (3)
  { serial_number: '148', name: 'Gulab Jamun (2 Pcs)', department: 'Desserts', food_type: 'Veg', rate_full: 65, rate_half: null, is_best_selling: false, print_kot: false },
  { serial_number: '149', name: 'Sizzling Brownie Ice Cream', department: 'Desserts', food_type: 'Veg', rate_full: 160, rate_half: null, is_best_selling: false, print_kot: true },
  { serial_number: '150', name: 'Malai Matka Kulfi', department: 'Desserts', food_type: 'Veg', rate_full: 85, rate_half: null, is_best_selling: false, print_kot: false },
];

export const DEMO_DEPARTMENTS = [
  'General',
  'Starters',
  'Tandoor',
  'Main Course',
  'Chinese',
  'Breads',
  'Rice & Biryani',
  'Beverages',
  'Desserts',
];
