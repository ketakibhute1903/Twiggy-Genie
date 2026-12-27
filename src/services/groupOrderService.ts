import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { getDb, runInTransaction } from '../db/database.js';
import type { GroupOrderMemberItem, GroupOrderView, UserProfile } from '../shared/types.js';
import { ServiceError } from './authService.js';
import { addToCart } from './cartService.js';
import { getDishRecord, getRestaurantRecord } from './catalogService.js';

export function createGroupOrder(
  user: UserProfile,
  input: { title?: string; restaurant_id?: string },
  db: DatabaseSync = getDb()
): GroupOrderView {
  const code = `TWG-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  let restId: string | null = null;
  if (input.restaurant_id) {
    const rest = getRestaurantRecord(input.restaurant_id, db);
    if (!rest.is_open) {
      throw new ServiceError('RESTAURANT_CLOSED', `${rest.name} is closed.`, 422);
    }
    restId = rest.id;
  }

  db.prepare(
    `INSERT INTO group_orders (code, host_user_id, title, city, restaurant_id, status, created_at)
     VALUES (?, ?, ?, ?, ?, 'OPEN', ?)`
  ).run(
    code,
    user.id,
    input.title?.trim() || `${user.name.split(' ')[0]}'s Group Order`,
    user.city,
    restId,
    new Date().toISOString()
  );

  return getGroupOrder(code, db);
}

export function getGroupOrder(code: string, db: DatabaseSync = getDb()): GroupOrderView {
  const normalized = code.trim().toUpperCase();
  const row = db
    .prepare(
      `SELECT g.*, u.name as host_name, r.name as restaurant_name
       FROM group_orders g
       JOIN users u ON u.id = g.host_user_id
       LEFT JOIN restaurants r ON r.id = g.restaurant_id
       WHERE g.code = ?`
    )
    .get(normalized) as any;

  if (!row) {
    throw new ServiceError('GROUP_NOT_FOUND', `Group order '${normalized}' not found.`, 404);
  }

  const itemRows = db
    .prepare(
      `SELECT gi.*, d.name as dish_name, d.price as unit_price, d.veg_type, d.allergens_json
       FROM group_order_items gi
       JOIN dishes d ON d.id = gi.dish_id
       WHERE gi.group_code = ?
       ORDER BY gi.created_at ASC`
    )
    .all(normalized) as any[];

  const members = new Set<string>();
  let total = 0;
  const items: GroupOrderMemberItem[] = itemRows.map((ir) => {
    members.add(ir.member_name.toLowerCase());
    total += Number(ir.unit_price) * Number(ir.quantity);
    return {
      id: ir.id,
      member_name: ir.member_name,
      dish_id: ir.dish_id,
      dish_name: ir.dish_name,
      restaurant_id: ir.restaurant_id,
      quantity: Number(ir.quantity),
      unit_price: Number(ir.unit_price),
      veg_type: ir.veg_type,
      allergens: JSON.parse(ir.allergens_json || '[]'),
      created_at: ir.created_at,
    };
  });

  return {
    code: row.code,
    host_user_id: row.host_user_id,
    host_name: row.host_name,
    title: row.title,
    city: row.city,
    restaurant_id: row.restaurant_id,
    restaurant_name: row.restaurant_name,
    status: row.status,
    items,
    total,
    member_count: members.size,
    created_at: row.created_at,
  };
}

export function addGroupOrderItem(
  code: string,
  input: { member_name: string; dish_id: string; quantity?: number },
  db: DatabaseSync = getDb()
): GroupOrderView {
  const group = getGroupOrder(code, db);
  if (group.status !== 'OPEN') {
    throw new ServiceError('GROUP_CLOSED', 'This group order is no longer accepting items.', 409);
  }
  const dish = getDishRecord(input.dish_id, db);
  const rest = getRestaurantRecord(dish.restaurant_id, db);
  if (!rest.is_open) {
    throw new ServiceError('RESTAURANT_CLOSED', `${rest.name} is currently closed.`, 422);
  }
  if (group.restaurant_id && group.restaurant_id !== rest.id) {
    throw new ServiceError(
      'RESTAURANT_MISMATCH',
      `This group order is locked to ${group.restaurant_name || group.restaurant_id}.`,
      409
    );
  }
  const qty = Math.max(1, Math.min(20, Math.floor(Number(input.quantity ?? 1))));
  const memberName = input.member_name.trim() || 'Guest';

  runInTransaction(db, () => {
    if (!group.restaurant_id) {
      db.prepare(`UPDATE group_orders SET restaurant_id = ? WHERE code = ?`).run(rest.id, group.code);
    }
    db.prepare(
      `INSERT INTO group_order_items (id, group_code, member_name, dish_id, restaurant_id, quantity, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      `gi_${crypto.randomBytes(6).toString('hex')}`,
      group.code,
      memberName,
      dish.id,
      rest.id,
      qty,
      new Date().toISOString()
    );
  });

  return getGroupOrder(group.code, db);
}

export function listUserGroupOrders(user: UserProfile, db: DatabaseSync = getDb()): GroupOrderView[] {
  const rows = db
    .prepare(`SELECT code FROM group_orders WHERE host_user_id = ? ORDER BY created_at DESC LIMIT 10`)
    .all(user.id) as Array<{ code: string }>;
  return rows.map((r) => getGroupOrder(r.code, db));
}

export function mergeGroupOrderToCart(
  host: UserProfile,
  code: string,
  db: DatabaseSync = getDb()
): { group: GroupOrderView; added: number; blocked: Array<{ dish_name: string; member_name: string; reason: string }> } {
  const group = getGroupOrder(code, db);
  if (group.host_user_id !== host.id) {
    throw new ServiceError('FORBIDDEN', 'Only the group order host can merge items into their cart.', 403);
  }
  const blocked: Array<{ dish_name: string; member_name: string; reason: string }> = [];
  let added = 0;

  for (const item of group.items) {
    try {
      addToCart(
        host,
        {
          dish_id: item.dish_id,
          quantity: item.quantity,
          added_by: item.member_name,
        },
        db
      );
      added++;
    } catch (err: any) {
      blocked.push({
        dish_name: item.dish_name,
        member_name: item.member_name,
        reason: err.message || 'Blocked by safety guardrails',
      });
    }
  }

  db.prepare(`UPDATE group_orders SET status = 'MERGED' WHERE code = ?`).run(group.code);
  return { group: getGroupOrder(group.code, db), added, blocked };
}
