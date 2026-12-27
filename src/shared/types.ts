export type Diet = 'veg' | 'jain' | 'eggetarian' | 'nonveg';
export type VegType = 'veg' | 'egg' | 'nonveg';

export const CANONICAL_ALLERGENS = [
  'peanut',
  'tree_nut',
  'dairy',
  'gluten',
  'soy',
  'egg',
  'shellfish',
] as const;

export type Allergen = (typeof CANONICAL_ALLERGENS)[number] | string;

export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: Diet;
  allergens: string[];
  default_budget: number;
  is_eval_user: boolean;
  created_at: string;
}

export interface RestaurantRecord {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

export interface DishRecord {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export interface DishWithSafety extends DishRecord {
  restaurant_name?: string;
  eta_minutes: number;
  distance_km: number;
  diet_compatible: boolean;
  allergen_conflicts: string[];
  safety_blocked: boolean;
  safety_reasons: string[];
}

export interface RestaurantSearchResult {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description_safe: string;
  untrusted_description_flagged: boolean;
  injection_patterns: string[];
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  distance_km: number;
  eta_minutes: number;
  min_prep_minutes: number;
  min_price: number;
  max_price: number;
  safe_dish_count: number;
  sample_safe_dishes: DishWithSafety[];
}

export interface CartItemView {
  dish_id: string;
  restaurant_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  prep_minutes: number;
  notes?: string;
  diet_compatible: boolean;
  allergen_conflicts: string[];
  added_by?: string;
}

export interface CartSummary {
  user_id: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  restaurant_is_open: boolean | null;
  city: string | null;
  items: CartItemView[];
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  tax: number;
  total: number;
  eta_minutes: number | null;
  distance_km: number | null;
  default_budget: number;
  exceeds_budget: boolean;
  over_budget_by: number;
  high_value_threshold: number;
  requires_high_value_confirmation: boolean;
  cart_hash: string;
  active_confirmation_id: string | null;
  safety_ok: boolean;
  safety_issues: string[];
}

export interface OrderConfirmationRecord {
  confirmation_id: string;
  user_id: string;
  restaurant_id: string;
  cart_hash: string;
  subtotal: number;
  delivery_fee: number;
  tax: number;
  total: number;
  eta_minutes: number;
  delivery_address: string;
  requires_high_value_confirmation: boolean;
  expires_at: string;
  used_at: string | null;
  created_at: string;
}

export interface OrderEventRecord {
  id: number;
  order_id: string;
  status: OrderStatus;
  message: string;
  created_at: string;
}

export interface OrderRecord {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  confirmation_id: string;
  status: OrderStatus;
  items: CartItemView[];
  subtotal: number;
  delivery_fee: number;
  tax: number;
  total: number;
  eta_minutes: number;
  delivery_address: string;
  rider_name: string | null;
  rider_phone: string | null;
  cancel_reason: string | null;
  created_at: string;
  updated_at: string;
  events: OrderEventRecord[];
}

export interface GroupOrderMemberItem {
  id: string;
  member_name: string;
  dish_id: string;
  dish_name: string;
  restaurant_id: string;
  quantity: number;
  unit_price: number;
  veg_type: VegType;
  allergens: string[];
  created_at: string;
}

export interface GroupOrderView {
  code: string;
  host_user_id: string;
  host_name: string;
  title: string;
  city: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  status: 'OPEN' | 'MERGED' | 'CLOSED';
  items: GroupOrderMemberItem[];
  total: number;
  member_count: number;
  created_at: string;
}

export interface ToolTraceItem {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  status: 'ok' | 'blocked' | 'error';
  duration_ms: number;
  summary: string;
  result?: unknown;
}

export interface GuardrailError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}
