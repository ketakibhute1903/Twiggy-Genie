export type Diet = 'veg' | 'jain' | 'eggetarian' | 'nonveg';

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

export interface ConfirmationCardData {
  confirmation_id: string;
  restaurant_name: string;
  total: number;
  eta_minutes: number;
  delivery_address: string;
  requires_high_value_confirmation: boolean;
  exceeds_budget: boolean;
  awaiting_second_confirmation?: boolean;
}

export interface ChatMessageItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  tool_traces: ToolTraceItem[];
  confirmationCard?: ConfirmationCardData | null;
  activeOrder?: OrderRecord | null;
  streaming?: boolean;
  created_at?: string;
}

export interface CartItemView {
  dish_id: string;
  restaurant_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  prep_minutes: number;
  diet_compatible: boolean;
  allergen_conflicts: string[];
  added_by?: string;
}

export interface CartSummary {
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
  default_budget: number;
  exceeds_budget: boolean;
  over_budget_by: number;
  high_value_threshold: number;
  requires_high_value_confirmation: boolean;
  active_confirmation_id: string | null;
  safety_ok: boolean;
  safety_issues: string[];
}

export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export interface OrderRecord {
  id: string;
  restaurant_id: string;
  restaurant_name: string;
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
  events: Array<{ id: number; status: OrderStatus; message: string; created_at: string }>;
}

export interface PreferencesData {
  order_count: number;
  favorite_restaurants: Array<{ restaurant_id: string; restaurant_name: string; count: number }>;
  frequent_dishes: Array<{
    dish_id: string;
    name: string;
    restaurant_id: string;
    restaurant_name: string;
    count: number;
    last_price: number;
  }>;
  average_spice_level: number | null;
  usual_prompt: string | null;
  time_context: {
    slot: string;
    label: string;
    suggestions: string[];
  };
}

export interface RestaurantItem {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description_safe: string;
  untrusted_description_flagged: boolean;
  injection_patterns: string[];
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  distance_km: number;
  eta_minutes: number;
  min_price: number;
  max_price: number;
  safe_dish_count: number;
}

export interface DishItem {
  id: string;
  restaurant_id: string;
  restaurant_name?: string;
  name: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
  eta_minutes: number;
  diet_compatible: boolean;
  allergen_conflicts: string[];
  safety_blocked: boolean;
  safety_reasons: string[];
}

export interface GroupOrderView {
  code: string;
  host_name: string;
  title: string;
  city: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  status: 'OPEN' | 'MERGED' | 'CLOSED';
  items: Array<{
    id: string;
    member_name: string;
    dish_id: string;
    dish_name: string;
    quantity: number;
    unit_price: number;
    veg_type: 'veg' | 'egg' | 'nonveg';
    allergens: string[];
  }>;
  total: number;
  member_count: number;
}

export const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Pune', 'Chennai'] as const;
export const ALLERGENS = ['peanut', 'tree_nut', 'dairy', 'gluten', 'soy', 'egg', 'shellfish'] as const;
export const DIETS: Array<{ value: Diet; label: string }> = [
  { value: 'veg', label: 'Vegetarian' },
  { value: 'jain', label: 'Jain' },
  { value: 'eggetarian', label: 'Eggetarian' },
  { value: 'nonveg', label: 'Non-Veg' },
];
