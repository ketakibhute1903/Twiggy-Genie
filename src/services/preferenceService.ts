import type { DatabaseSync } from 'node:sqlite';
import { getDb } from '../db/database.js';
import type { UserProfile } from '../shared/types.js';
import { listUserOrders } from './orderService.js';

export interface UserPreferencesMemory {
  order_count: number;
  favorite_restaurants: Array<{ restaurant_id: string; restaurant_name: string; count: number }>;
  frequent_dishes: Array<{ dish_id: string; name: string; restaurant_id: string; restaurant_name: string; count: number; last_price: number }>;
  average_spice_level: number | null;
  usual_prompt: string | null;
  time_context: {
    slot: 'breakfast' | 'lunch' | 'evening_snacks' | 'dinner' | 'late_night';
    label: string;
    suggestions: string[];
  };
}

export function getTimeOfDayContext(date = new Date()): UserPreferencesMemory['time_context'] {
  const hour = date.getHours();
  if (hour >= 6 && hour < 11) {
    return {
      slot: 'breakfast',
      label: 'Morning Breakfast',
      suggestions: ['Light dosa under ₹250', 'Quick idli sambar in 25 min', 'Healthy breakfast bowl'],
    };
  }
  if (hour >= 11 && hour < 16) {
    return {
      slot: 'lunch',
      label: 'Lunch Hour',
      suggestions: ['Spicy lunch under ₹300 in 30 min', 'High-rated thali or biryani', 'Quick Jain-friendly lunch'],
    };
  }
  if (hour >= 16 && hour < 19) {
    return {
      slot: 'evening_snacks',
      label: 'Evening Snacks',
      suggestions: ['Crispy street food under ₹200', 'Dessert under ₹150', 'Spicy snack combo'],
    };
  }
  if (hour >= 19 && hour < 23) {
    return {
      slot: 'dinner',
      label: 'Dinner Time',
      suggestions: ['Dinner under ₹350 with fast ETA', 'Order for two tonight', 'North Indian comfort meal'],
    };
  }
  return {
    slot: 'late_night',
    label: 'Late Night Cravings',
    suggestions: ['Quick comfort food under ₹300', 'Biryani delivered fast', 'Sweet dessert under ₹180'],
  };
}

export function getUserPreferencesMemory(
  user: UserProfile,
  db: DatabaseSync = getDb()
): UserPreferencesMemory {
  const orders = listUserOrders(user, db).filter((o) => o.status !== 'CANCELLED');
  const restCount = new Map<string, { restaurant_id: string; restaurant_name: string; count: number }>();
  const dishCount = new Map<
    string,
    { dish_id: string; name: string; restaurant_id: string; restaurant_name: string; count: number; last_price: number }
  >();
  let spiceSum = 0;
  let spiceN = 0;

  for (const o of orders) {
    const rEntry = restCount.get(o.restaurant_id) || {
      restaurant_id: o.restaurant_id,
      restaurant_name: o.restaurant_name,
      count: 0,
    };
    rEntry.count++;
    restCount.set(o.restaurant_id, rEntry);

    for (const item of o.items) {
      const dEntry = dishCount.get(item.dish_id) || {
        dish_id: item.dish_id,
        name: item.name,
        restaurant_id: o.restaurant_id,
        restaurant_name: o.restaurant_name,
        count: 0,
        last_price: item.unit_price,
      };
      dEntry.count += item.quantity;
      dEntry.last_price = item.unit_price;
      dishCount.set(item.dish_id, dEntry);
      spiceSum += item.spice_level * item.quantity;
      spiceN += item.quantity;
    }
  }

  const favoriteRestaurants = [...restCount.values()].sort((a, b) => b.count - a.count).slice(0, 3);
  const frequentDishes = [...dishCount.values()].sort((a, b) => b.count - a.count).slice(0, 4);

  const usualPrompt =
    frequentDishes.length > 0
      ? `Your usual ${frequentDishes[0].name} from ${frequentDishes[0].restaurant_name}?`
      : null;

  return {
    order_count: orders.length,
    favorite_restaurants: favoriteRestaurants,
    frequent_dishes: frequentDishes,
    average_spice_level: spiceN > 0 ? Math.round((spiceSum / spiceN) * 10) / 10 : null,
    usual_prompt: usualPrompt,
    time_context: getTimeOfDayContext(),
  };
}
