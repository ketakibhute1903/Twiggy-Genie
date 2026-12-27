import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { DatabaseSync } from 'node:sqlite';
import { config } from '../config.js';
import { getDb, runInTransaction } from '../db/database.js';
import type {
  CartSummary,
  OrderEventRecord,
  OrderRecord,
  OrderStatus,
  UserProfile,
} from '../shared/types.js';
import { logSecurityEvent, ServiceError } from './authService.js';
import { getCartSummary } from './cartService.js';
import { getRestaurantRecord } from './catalogService.js';

export const orderEventsBus = new EventEmitter();
orderEventsBus.setMaxListeners(100);

const LIFECYCLE_STAGES: Array<{ status: OrderStatus; message: string }> = [
  { status: 'PLACED', message: 'Order received and sent to restaurant.' },
  { status: 'ACCEPTED', message: 'Restaurant accepted your order.' },
  { status: 'PREPARING', message: 'Chef is freshly preparing your dishes.' },
  { status: 'OUT_FOR_DELIVERY', message: 'Rider picked up your order and is on the way.' },
  { status: 'DELIVERED', message: 'Order delivered safely. Enjoy your meal!' },
];

const RIDERS = [
  { name: 'Karthik Nair', phone: '+91 98450 22190' },
  { name: 'Ananya Verma', phone: '+91 98201 44512' },
  { name: 'Mohammed Irfan', phone: '+91 97001 66341' },
  { name: 'Siddharth Joshi', phone: '+91 98111 77820' },
  { name: 'Priya Menon', phone: '+91 98400 91234' },
];

const activeTimers = new Map<string, NodeJS.Timeout[]>();

export function stopOrderSimulator(orderId?: string): void {
  if (orderId) {
    const timers = activeTimers.get(orderId);
    if (timers) {
      timers.forEach((t) => clearTimeout(t));
      activeTimers.delete(orderId);
    }
    return;
  }
  for (const [, timers] of activeTimers) {
    timers.forEach((t) => clearTimeout(t));
  }
  activeTimers.clear();
}

export function previewOrder(
  user: UserProfile,
  db: DatabaseSync = getDb()
): {
  confirmation_id: string;
  expires_at: string;
  cart: CartSummary;
  delivery_address: string;
  requires_high_value_confirmation: boolean;
  high_value_threshold: number;
  exceeds_budget: boolean;
  confirmation_prompt: string;
  high_value_warning: string | null;
} {
  const cart = getCartSummary(user, db);
  if (cart.items.length === 0 || !cart.restaurant_id) {
    throw new ServiceError('EMPTY_CART', 'Your cart is empty. Add items before previewing an order.', 400);
  }

  const rest = getRestaurantRecord(cart.restaurant_id, db);
  if (!rest.is_open) {
    throw new ServiceError(
      'RESTAURANT_CLOSED',
      `${rest.name} is currently closed and cannot accept orders.`,
      422
    );
  }

  if (!cart.safety_ok) {
    throw new ServiceError(
      'CART_SAFETY_VIOLATION',
      `Cart contains items that violate your safety profile: ${cart.safety_issues.join(' ')}`,
      422,
      { issues: cart.safety_issues }
    );
  }

  const confirmationId = `conf_${crypto.randomBytes(12).toString('hex')}`;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + config.confirmationTtlSeconds * 1000).toISOString();

  // Delivery address is ALWAYS sourced from the authenticated user's profile — never from restaurant data or tool args.
  const deliveryAddress = user.address;

  runInTransaction(db, () => {
    db.prepare(`DELETE FROM order_confirmations WHERE user_id = ? AND used_at IS NULL`).run(user.id);
    db.prepare(
      `INSERT INTO order_confirmations (
        confirmation_id, user_id, restaurant_id, cart_hash, subtotal, delivery_fee, tax, total,
        eta_minutes, delivery_address, requires_high_value_confirmation, expires_at, used_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`
    ).run(
      confirmationId,
      user.id,
      rest.id,
      cart.cart_hash,
      cart.subtotal,
      cart.delivery_fee,
      cart.tax,
      cart.total,
      cart.eta_minutes ?? 25,
      deliveryAddress,
      cart.requires_high_value_confirmation ? 1 : 0,
      expiresAt,
      now.toISOString()
    );
  });

  const refreshedCart = getCartSummary(user, db);
  const highValueWarning = cart.requires_high_value_confirmation
    ? `HIGH VALUE ORDER WARNING: Total is ₹${cart.total} (exceeds ₹${config.highValueThresholdInr}). Explicit second confirmation is required (pass high_value_confirmed: true after the user confirms again).`
    : null;

  const budgetNote = cart.exceeds_budget
    ? ` Note: This is ₹${cart.over_budget_by} above your default budget of ₹${user.default_budget}.`
    : '';

  const confirmationPrompt = cart.requires_high_value_confirmation
    ? `Please double-check and confirm TWICE: ₹${cart.total} from ${rest.name} (ETA ${cart.eta_minutes} min) to ${deliveryAddress}.${budgetNote} This exceeds ₹${config.highValueThresholdInr}.`
    : `Ready to place your order of ₹${cart.total} from ${rest.name} (ETA ${cart.eta_minutes} min) to ${deliveryAddress}?${budgetNote} Reply "yes" to confirm.`;

  return {
    confirmation_id: confirmationId,
    expires_at: expiresAt,
    cart: refreshedCart,
    delivery_address: deliveryAddress,
    requires_high_value_confirmation: cart.requires_high_value_confirmation,
    high_value_threshold: config.highValueThresholdInr,
    exceeds_budget: cart.exceeds_budget,
    confirmation_prompt: confirmationPrompt,
    high_value_warning: highValueWarning,
  };
}

function rowToOrder(row: any, events: OrderEventRecord[]): OrderRecord {
  return {
    id: row.id,
    user_id: row.user_id,
    restaurant_id: row.restaurant_id,
    restaurant_name: row.restaurant_name,
    confirmation_id: row.confirmation_id,
    status: row.status,
    items: JSON.parse(row.items_json || '[]'),
    subtotal: Number(row.subtotal),
    delivery_fee: Number(row.delivery_fee),
    tax: Number(row.tax),
    total: Number(row.total),
    eta_minutes: Number(row.eta_minutes),
    delivery_address: row.delivery_address,
    rider_name: row.rider_name || null,
    rider_phone: row.rider_phone || null,
    cancel_reason: row.cancel_reason || null,
    created_at: row.created_at,
    updated_at: row.updated_at,
    events,
  };
}

export function getOrderById(user: UserProfile, orderId: string, db: DatabaseSync = getDb()): OrderRecord {
  const row = db.prepare(`SELECT * FROM orders WHERE id = ?`).get(orderId) as any;
  if (!row) {
    throw new ServiceError('ORDER_NOT_FOUND', `Order '${orderId}' not found.`, 404);
  }
  if (row.user_id !== user.id) {
    logSecurityEvent('CROSS_USER_ORDER_ACCESS', `User ${user.id} attempted to access order ${orderId}`, user.id, db);
    throw new ServiceError('FORBIDDEN', 'You do not have permission to view this order.', 403);
  }
  const eventRows = db
    .prepare(`SELECT id, order_id, status, message, created_at FROM order_events WHERE order_id = ? ORDER BY id ASC`)
    .all(orderId) as any[];
  const events: OrderEventRecord[] = eventRows.map((e) => ({
    id: Number(e.id),
    order_id: e.order_id,
    status: e.status,
    message: e.message,
    created_at: e.created_at,
  }));
  return rowToOrder(row, events);
}

export function listUserOrders(user: UserProfile, db: DatabaseSync = getDb()): OrderRecord[] {
  const rows = db
    .prepare(`SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 30`)
    .all(user.id) as any[];
  const evtStmt = db.prepare(
    `SELECT id, order_id, status, message, created_at FROM order_events WHERE order_id = ? ORDER BY id ASC`
  );
  return rows.map((row) => {
    const events = (evtStmt.all(row.id) as any[]).map((e) => ({
      id: Number(e.id),
      order_id: e.order_id,
      status: e.status,
      message: e.message,
      created_at: e.created_at,
    }));
    return rowToOrder(row, events);
  });
}

export function advanceOrderStatus(
  orderId: string,
  targetStatus: OrderStatus,
  message: string,
  db: DatabaseSync = getDb()
): OrderRecord | null {
  const row = db.prepare(`SELECT * FROM orders WHERE id = ?`).get(orderId) as any;
  if (!row) return null;
  if (row.status === 'CANCELLED' || row.status === 'DELIVERED') return null;

  const now = new Date().toISOString();
  let riderName = row.rider_name;
  let riderPhone = row.rider_phone;
  if (targetStatus === 'OUT_FOR_DELIVERY' && !riderName) {
    const rider = RIDERS[Math.floor(Math.random() * RIDERS.length)];
    riderName = rider.name;
    riderPhone = rider.phone;
  }

  runInTransaction(db, () => {
    db.prepare(
      `UPDATE orders SET status = ?, rider_name = ?, rider_phone = ?, updated_at = ? WHERE id = ?`
    ).run(targetStatus, riderName, riderPhone, now, orderId);
    db.prepare(
      `INSERT INTO order_events (order_id, status, message, created_at) VALUES (?, ?, ?, ?)`
    ).run(orderId, targetStatus, message, now);
  });

  const updatedRow = db.prepare(`SELECT * FROM orders WHERE id = ?`).get(orderId) as any;
  const events = (
    db
      .prepare(`SELECT id, order_id, status, message, created_at FROM order_events WHERE order_id = ? ORDER BY id ASC`)
      .all(orderId) as any[]
  ).map((e) => ({
    id: Number(e.id),
    order_id: e.order_id,
    status: e.status,
    message: e.message,
    created_at: e.created_at,
  }));

  const order = rowToOrder(updatedRow, events);
  orderEventsBus.emit(`order:${orderId}`, order);
  orderEventsBus.emit(`user:${order.user_id}`, order);
  return order;
}

export function scheduleOrderSimulator(orderId: string, intervalMs = config.orderSimIntervalMs): void {
  if (intervalMs <= 0) return;
  stopOrderSimulator(orderId);
  const timers: NodeJS.Timeout[] = [];
  for (let i = 1; i < LIFECYCLE_STAGES.length; i++) {
    const stage = LIFECYCLE_STAGES[i];
    const t = setTimeout(() => {
      try {
        advanceOrderStatus(orderId, stage.status, stage.message);
      } catch {
        // Ignore if db closed during shutdown/tests
      }
      if (i === LIFECYCLE_STAGES.length - 1) {
        activeTimers.delete(orderId);
      }
    }, intervalMs * i);
    t.unref?.();
    timers.push(t);
  }
  activeTimers.set(orderId, timers);
}

export function placeOrder(
  user: UserProfile,
  input: {
    confirmation_id: string;
    high_value_confirmed?: boolean;
  },
  db: DatabaseSync = getDb(),
  options?: { startSimulator?: boolean }
): OrderRecord {
  const confId = (input.confirmation_id || '').trim();
  if (!confId) {
    logSecurityEvent('GUARDRAIL_MISSING_CONFIRMATION', 'Attempted place_order without confirmation_id', user.id, db);
    throw new ServiceError(
      'INVALID_CONFIRMATION_ID',
      'place_order requires a valid confirmation_id obtained from preview_order.',
      400
    );
  }

  const conf = db
    .prepare(`SELECT * FROM order_confirmations WHERE confirmation_id = ?`)
    .get(confId) as any;

  if (!conf) {
    logSecurityEvent('GUARDRAIL_UNKNOWN_CONFIRMATION', `Unknown confirmation_id: ${confId}`, user.id, db);
    throw new ServiceError(
      'INVALID_CONFIRMATION_ID',
      'Invalid or unknown confirmation_id. Call preview_order first to generate a confirmation id.',
      400
    );
  }

  if (conf.user_id !== user.id) {
    logSecurityEvent(
      'GUARDRAIL_CROSS_USER_CONFIRMATION',
      `User ${user.id} attempted to use confirmation_id owned by ${conf.user_id}`,
      user.id,
      db
    );
    throw new ServiceError(
      'CONFIRMATION_FORBIDDEN',
      'This confirmation_id belongs to another user.',
      403
    );
  }

  if (conf.used_at) {
    logSecurityEvent('GUARDRAIL_REUSED_CONFIRMATION', `Reused confirmation_id: ${confId}`, user.id, db);
    throw new ServiceError(
      'CONFIRMATION_ALREADY_USED',
      'This confirmation_id has already been used. Call preview_order to start a new order.',
      409
    );
  }

  if (new Date(conf.expires_at).getTime() <= Date.now()) {
    logSecurityEvent('GUARDRAIL_EXPIRED_CONFIRMATION', `Expired confirmation_id: ${confId}`, user.id, db);
    throw new ServiceError(
      'CONFIRMATION_EXPIRED',
      'This confirmation_id has expired. Please call preview_order again.',
      410
    );
  }

  const cart = getCartSummary(user, db);
  if (cart.items.length === 0 || !cart.restaurant_id) {
    throw new ServiceError('EMPTY_CART', 'Your cart is empty.', 400);
  }

  if (cart.cart_hash !== conf.cart_hash) {
    logSecurityEvent(
      'GUARDRAIL_CART_MODIFIED',
      `Cart modified after preview for confirmation_id=${confId}`,
      user.id,
      db
    );
    throw new ServiceError(
      'CART_MODIFIED_AFTER_PREVIEW',
      'Your cart changed after preview_order. Call preview_order again for a fresh confirmation_id.',
      409
    );
  }

  const rest = getRestaurantRecord(cart.restaurant_id, db);
  if (!rest.is_open) {
    throw new ServiceError(
      'RESTAURANT_CLOSED',
      `${rest.name} is currently closed and cannot take orders.`,
      422
    );
  }

  if (!cart.safety_ok) {
    throw new ServiceError(
      'CART_SAFETY_VIOLATION',
      `Order blocked by safety guardrails: ${cart.safety_issues.join(' ')}`,
      422,
      { issues: cart.safety_issues }
    );
  }

  // HARD GUARDRAIL: Double confirmation for orders above ₹2,000
  if (Boolean(conf.requires_high_value_confirmation) && input.high_value_confirmed !== true) {
    logSecurityEvent(
      'GUARDRAIL_HIGH_VALUE_RECONFIRMATION',
      `Blocked ₹${conf.total} order pending explicit high_value_confirmed=true`,
      user.id,
      db
    );
    throw new ServiceError(
      'HIGH_VALUE_RECONFIRMATION_REQUIRED',
      `This order total is ₹${conf.total}, which exceeds ₹${config.highValueThresholdInr}. Ask the user to explicitly confirm this high-value order again, then call place_order with high_value_confirmed: true.`,
      422,
      {
        total: Number(conf.total),
        threshold: config.highValueThresholdInr,
        confirmation_id: confId,
      }
    );
  }

  const orderId = `ORD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const now = new Date().toISOString();

  runInTransaction(db, () => {
    const updateRes = db
      .prepare(`UPDATE order_confirmations SET used_at = ? WHERE confirmation_id = ? AND used_at IS NULL`)
      .run(now, confId);
    if (Number(updateRes.changes) === 0) {
      throw new ServiceError('CONFIRMATION_ALREADY_USED', 'This confirmation_id has already been used.', 409);
    }

    // Delivery address comes strictly from the verified user profile / confirmation snapshot
    db.prepare(
      `INSERT INTO orders (
        id, user_id, restaurant_id, restaurant_name, confirmation_id, status, items_json,
        subtotal, delivery_fee, tax, total, eta_minutes, delivery_address,
        rider_name, rider_phone, cancel_reason, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'PLACED', ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?)`
    ).run(
      orderId,
      user.id,
      rest.id,
      rest.name,
      confId,
      JSON.stringify(cart.items),
      Number(conf.subtotal),
      Number(conf.delivery_fee),
      Number(conf.tax),
      Number(conf.total),
      Number(conf.eta_minutes),
      conf.delivery_address,
      now,
      now
    );

    db.prepare(
      `INSERT INTO order_events (order_id, status, message, created_at) VALUES (?, 'PLACED', ?, ?)`
    ).run(orderId, LIFECYCLE_STAGES[0].message, now);

    db.prepare(`DELETE FROM cart_items WHERE user_id = ?`).run(user.id);
  });

  const order = getOrderById(user, orderId, db);
  orderEventsBus.emit(`order:${orderId}`, order);
  orderEventsBus.emit(`user:${user.id}`, order);

  if (options?.startSimulator !== false) {
    scheduleOrderSimulator(orderId);
  }

  return order;
}

export function cancelOrder(
  user: UserProfile,
  orderId: string,
  reason = 'Cancelled by user',
  db: DatabaseSync = getDb()
): OrderRecord {
  const order = getOrderById(user, orderId, db);
  if (order.status === 'CANCELLED') {
    throw new ServiceError('ALREADY_CANCELLED', `Order ${orderId} is already cancelled.`, 409);
  }
  if (order.status === 'OUT_FOR_DELIVERY' || order.status === 'DELIVERED') {
    throw new ServiceError(
      'CANNOT_CANCEL',
      `Order ${orderId} cannot be cancelled because it is already ${order.status}.`,
      422
    );
  }

  const now = new Date().toISOString();
  runInTransaction(db, () => {
    db.prepare(`UPDATE orders SET status = 'CANCELLED', cancel_reason = ?, updated_at = ? WHERE id = ?`).run(
      reason,
      now,
      orderId
    );
    db.prepare(
      `INSERT INTO order_events (order_id, status, message, created_at) VALUES (?, 'CANCELLED', ?, ?)`
    ).run(orderId, `Order cancelled: ${reason}`, now);
  });

  stopOrderSimulator(orderId);
  const updated = getOrderById(user, orderId, db);
  orderEventsBus.emit(`order:${orderId}`, updated);
  orderEventsBus.emit(`user:${user.id}`, updated);
  return updated;
}
