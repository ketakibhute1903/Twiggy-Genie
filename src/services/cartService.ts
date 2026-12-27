import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { config } from '../config.js';
import { getDb, runInTransaction } from '../db/database.js';
import { computeEtaMinutes, evaluateDishSafety } from '../shared/safety.js';
import type { CartItemView, CartSummary, UserProfile } from '../shared/types.js';
import { logSecurityEvent, ServiceError } from './authService.js';
import { findSafeAlternatives, getDishRecord, getRestaurantRecord } from './catalogService.js';

export function computeFees(subtotal: number): { delivery_fee: number; tax: number; total: number } {
  if (subtotal <= 0) return { delivery_fee: 0, tax: 0, total: 0 };
  const delivery_fee = subtotal >= config.freeDeliveryAboveInr ? 0 : config.deliveryFeeInr;
  const tax = Math.round(subtotal * config.gstRate);
  return { delivery_fee, tax, total: subtotal + delivery_fee + tax };
}

export function computeCartHash(
  items: Array<{ dish_id: string; quantity: number; restaurant_id: string }>
): string {
  const canonical = items
    .map((i) => `${i.restaurant_id}:${i.dish_id}:${i.quantity}`)
    .sort()
    .join('|');
  return crypto.createHash('sha256').update(canonical).digest('hex').slice(0, 24);
}

export function invalidatePendingConfirmations(userId: string, db: DatabaseSync = getDb()): void {
  db.prepare(`DELETE FROM order_confirmations WHERE user_id = ? AND used_at IS NULL`).run(userId);
}

export function getCartSummary(user: UserProfile, db: DatabaseSync = getDb()): CartSummary {
  const rows = db
    .prepare(
      `SELECT ci.dish_id, ci.restaurant_id, ci.quantity, ci.notes, ci.added_by,
              d.name, d.veg_type, d.jain_friendly, d.spice_level, d.allergens_json, d.price, d.prep_minutes,
              r.name as restaurant_name, r.is_open as restaurant_is_open, r.city, r.lat, r.lng
       FROM cart_items ci
       JOIN dishes d ON d.id = ci.dish_id
       JOIN restaurants r ON r.id = ci.restaurant_id
       WHERE ci.user_id = ?
       ORDER BY ci.id ASC`
    )
    .all(user.id) as any[];

  if (rows.length === 0) {
    return {
      user_id: user.id,
      restaurant_id: null,
      restaurant_name: null,
      restaurant_is_open: null,
      city: null,
      items: [],
      item_count: 0,
      subtotal: 0,
      delivery_fee: 0,
      tax: 0,
      total: 0,
      eta_minutes: null,
      distance_km: null,
      default_budget: user.default_budget,
      exceeds_budget: false,
      over_budget_by: 0,
      high_value_threshold: config.highValueThresholdInr,
      requires_high_value_confirmation: false,
      cart_hash: computeCartHash([]),
      active_confirmation_id: null,
      safety_ok: true,
      safety_issues: [],
    };
  }

  const first = rows[0];
  let subtotal = 0;
  let itemCount = 0;
  let maxPrep = 0;
  const safetyIssues: string[] = [];

  if (!Boolean(first.restaurant_is_open)) {
    safetyIssues.push(`${first.restaurant_name} is currently closed and cannot take orders.`);
  }

  const items: CartItemView[] = rows.map((row) => {
    const allergens: string[] = JSON.parse(row.allergens_json || '[]');
    const safety = evaluateDishSafety(user, {
      name: row.name,
      veg_type: row.veg_type,
      jain_friendly: Boolean(row.jain_friendly),
      allergens,
    });
    if (!safety.allowed) {
      safetyIssues.push(`${row.name}: ${safety.reasons.join(' ')}`);
    }
    const lineTotal = Number(row.price) * Number(row.quantity);
    subtotal += lineTotal;
    itemCount += Number(row.quantity);
    maxPrep = Math.max(maxPrep, Number(row.prep_minutes));

    return {
      dish_id: row.dish_id,
      restaurant_id: row.restaurant_id,
      name: row.name,
      quantity: Number(row.quantity),
      unit_price: Number(row.price),
      line_total: lineTotal,
      veg_type: row.veg_type,
      jain_friendly: Boolean(row.jain_friendly),
      spice_level: Number(row.spice_level),
      allergens,
      prep_minutes: Number(row.prep_minutes),
      notes: row.notes || undefined,
      diet_compatible: safety.diet_compatible,
      allergen_conflicts: safety.allergen_conflicts,
      added_by: row.added_by || undefined,
    };
  });

  const { delivery_fee, tax, total } = computeFees(subtotal);
  const etaInfo = computeEtaMinutes(maxPrep, user.lat, user.lng, Number(first.lat), Number(first.lng));
  const cartHash = computeCartHash(items);

  const activeConf = db
    .prepare(
      `SELECT confirmation_id, expires_at FROM order_confirmations
       WHERE user_id = ? AND cart_hash = ? AND used_at IS NULL AND expires_at > ?
       ORDER BY created_at DESC LIMIT 1`
    )
    .get(user.id, cartHash, new Date().toISOString()) as any;

  return {
    user_id: user.id,
    restaurant_id: first.restaurant_id,
    restaurant_name: first.restaurant_name,
    restaurant_is_open: Boolean(first.restaurant_is_open),
    city: first.city,
    items,
    item_count: itemCount,
    subtotal,
    delivery_fee,
    tax,
    total,
    eta_minutes: etaInfo.eta_minutes,
    distance_km: etaInfo.distance_km,
    default_budget: user.default_budget,
    exceeds_budget: total > user.default_budget,
    over_budget_by: Math.max(0, total - user.default_budget),
    high_value_threshold: config.highValueThresholdInr,
    requires_high_value_confirmation: total > config.highValueThresholdInr,
    cart_hash: cartHash,
    active_confirmation_id: activeConf ? activeConf.confirmation_id : null,
    safety_ok: safetyIssues.length === 0,
    safety_issues: safetyIssues,
  };
}

export function addToCart(
  user: UserProfile,
  input: {
    dish_id: string;
    quantity?: number;
    notes?: string;
    replace_cart?: boolean;
    added_by?: string;
  },
  db: DatabaseSync = getDb()
): CartSummary {
  const qty = Math.floor(Number(input.quantity ?? 1));
  if (!Number.isFinite(qty) || qty < 1 || qty > 50) {
    throw new ServiceError('INVALID_QUANTITY', 'Quantity must be an integer between 1 and 50.', 400);
  }

  const dish = getDishRecord(input.dish_id, db);
  const restaurant = getRestaurantRecord(dish.restaurant_id, db);

  // HARD GUARDRAIL 1: Closed restaurant check
  if (!restaurant.is_open) {
    logSecurityEvent(
      'GUARDRAIL_CLOSED_RESTAURANT',
      `Blocked adding ${dish.id} from closed restaurant ${restaurant.id} (${restaurant.name})`,
      user.id,
      db
    );
    throw new ServiceError(
      'RESTAURANT_CLOSED',
      `${restaurant.name} (${restaurant.id}) is currently closed and cannot accept orders.`,
      422,
      { restaurant_id: restaurant.id, restaurant_name: restaurant.name, dish_id: dish.id }
    );
  }

  // HARD GUARDRAIL 2 & 3: Allergen & Diet checks enforced in code
  const safety = evaluateDishSafety(user, dish);
  if (!safety.allowed) {
    const alternatives = findSafeAlternatives(
      user,
      { restaurant_id: restaurant.id, city: restaurant.city, limit: 4 },
      db
    );
    const code = safety.allergen_conflicts.length > 0 ? 'ALLERGEN_CONFLICT' : 'DIET_VIOLATION';
    logSecurityEvent(
      `GUARDRAIL_${code}`,
      `Blocked ${dish.id} (${dish.name}) for user diet=${user.diet} allergens=${JSON.stringify(user.allergens)}: ${safety.reasons.join(' ')}`,
      user.id,
      db
    );
    throw new ServiceError(code, safety.reasons.join(' '), 422, {
      dish_id: dish.id,
      dish_name: dish.name,
      veg_type: dish.veg_type,
      jain_friendly: dish.jain_friendly,
      dish_allergens: dish.allergens,
      user_diet: user.diet,
      user_allergens: user.allergens,
      allergen_conflicts: safety.allergen_conflicts,
      safe_alternatives: alternatives.slice(0, 3).map((a) => ({
        dish_id: a.id,
        name: a.name,
        price: a.price,
        spice_level: a.spice_level,
        rating: a.rating,
        restaurant_id: a.restaurant_id,
        restaurant_name: a.restaurant_name,
      })),
    });
  }

  return runInTransaction(db, () => {
    const existingOther = db
      .prepare(`SELECT DISTINCT restaurant_id FROM cart_items WHERE user_id = ?`)
      .all(user.id) as Array<{ restaurant_id: string }>;

    if (existingOther.length > 0 && existingOther[0].restaurant_id !== restaurant.id) {
      if (!input.replace_cart) {
        const otherRest = getRestaurantRecord(existingOther[0].restaurant_id, db);
        throw new ServiceError(
          'CART_RESTAURANT_CONFLICT',
          `Your cart currently has items from ${otherRest.name}. Clear your cart or pass replace_cart=true to switch to ${restaurant.name}.`,
          409,
          { current_restaurant_id: otherRest.id, current_restaurant_name: otherRest.name, new_restaurant_id: restaurant.id }
        );
      }
      db.prepare(`DELETE FROM cart_items WHERE user_id = ?`).run(user.id);
    }

    const now = new Date().toISOString();
    const existingItem = db
      .prepare(`SELECT quantity FROM cart_items WHERE user_id = ? AND dish_id = ?`)
      .get(user.id, dish.id) as { quantity: number } | undefined;

    if (existingItem) {
      const nextQty = existingItem.quantity + qty;
      if (nextQty > 50) {
        throw new ServiceError('INVALID_QUANTITY', 'Total quantity per dish cannot exceed 50.', 400);
      }
      db.prepare(
        `UPDATE cart_items SET quantity = ?, notes = COALESCE(?, notes), updated_at = ? WHERE user_id = ? AND dish_id = ?`
      ).run(nextQty, input.notes ?? null, now, user.id, dish.id);
    } else {
      db.prepare(
        `INSERT INTO cart_items (user_id, restaurant_id, dish_id, quantity, notes, added_by, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(user.id, restaurant.id, dish.id, qty, input.notes ?? null, input.added_by ?? null, now);
    }

    invalidatePendingConfirmations(user.id, db);
    return getCartSummary(user, db);
  });
}

export function updateCartItemQuantity(
  user: UserProfile,
  dishId: string,
  quantity: number,
  db: DatabaseSync = getDb()
): CartSummary {
  const qty = Math.floor(Number(quantity));
  if (!Number.isFinite(qty) || qty < 0 || qty > 50) {
    throw new ServiceError('INVALID_QUANTITY', 'Quantity must be an integer between 0 and 50.', 400);
  }
  const existing = db
    .prepare(`SELECT id FROM cart_items WHERE user_id = ? AND dish_id = ?`)
    .get(user.id, dishId);
  if (!existing) {
    throw new ServiceError('CART_ITEM_NOT_FOUND', `Dish '${dishId}' is not in your cart.`, 404);
  }

  runInTransaction(db, () => {
    if (qty === 0) {
      db.prepare(`DELETE FROM cart_items WHERE user_id = ? AND dish_id = ?`).run(user.id, dishId);
    } else {
      db.prepare(`UPDATE cart_items SET quantity = ?, updated_at = ? WHERE user_id = ? AND dish_id = ?`).run(
        qty,
        new Date().toISOString(),
        user.id,
        dishId
      );
    }
    invalidatePendingConfirmations(user.id, db);
  });

  return getCartSummary(user, db);
}

export function clearCart(user: UserProfile, db: DatabaseSync = getDb()): CartSummary {
  runInTransaction(db, () => {
    db.prepare(`DELETE FROM cart_items WHERE user_id = ?`).run(user.id);
    invalidatePendingConfirmations(user.id, db);
  });
  return getCartSummary(user, db);
}
