import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { config } from '../config.js';
import type { DishRecord, RestaurantRecord } from '../shared/types.js';
import { getCityDefaults } from '../shared/safety.js';

export function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const s = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, s, 64).toString('hex');
  return { hash, salt: s };
}

export function verifyPassword(password: string, expectedHash: string, salt: string): boolean {
  const { hash } = hashPassword(password, salt);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function seedDatabase(db: DatabaseSync, options?: { seedDemoUsers?: boolean; seedDir?: string }): {
  restaurantsSeeded: number;
  dishesSeeded: number;
  demoUsersSeeded: number;
} {
  const seedDir = options?.seedDir || config.seedDir;
  const restaurantsPath = path.join(seedDir, 'restaurants.json');
  const dishesPath = path.join(seedDir, 'dishes.json');

  const restaurants: RestaurantRecord[] = JSON.parse(fs.readFileSync(restaurantsPath, 'utf8'));
  const dishes: DishRecord[] = JSON.parse(fs.readFileSync(dishesPath, 'utf8'));

  const upsertRestaurant = db.prepare(`
    INSERT INTO restaurants (id, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      city = excluded.city,
      cuisine = excluded.cuisine,
      description = excluded.description,
      lat = excluded.lat,
      lng = excluded.lng,
      rating = excluded.rating,
      open_hours = excluded.open_hours,
      is_open = excluded.is_open,
      price_band = excluded.price_band
  `);

  const upsertDish = db.prepare(`
    INSERT INTO dishes (id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens_json, price, prep_minutes, rating)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      restaurant_id = excluded.restaurant_id,
      name = excluded.name,
      veg_type = excluded.veg_type,
      jain_friendly = excluded.jain_friendly,
      spice_level = excluded.spice_level,
      allergens_json = excluded.allergens_json,
      price = excluded.price,
      prep_minutes = excluded.prep_minutes,
      rating = excluded.rating
  `);

  db.exec('BEGIN');
  try {
    for (const r of restaurants) {
      upsertRestaurant.run(
        r.id,
        r.name,
        r.city,
        r.cuisine,
        r.description,
        r.lat,
        r.lng,
        r.rating,
        r.open_hours,
        r.is_open ? 1 : 0,
        r.price_band
      );
    }

    for (const d of dishes) {
      upsertDish.run(
        d.id,
        d.restaurant_id,
        d.name,
        d.veg_type,
        d.jain_friendly ? 1 : 0,
        d.spice_level,
        JSON.stringify(d.allergens || []),
        d.price,
        d.prep_minutes,
        d.rating
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  let demoUsersSeeded = 0;
  if (options?.seedDemoUsers !== false) {
    const now = new Date().toISOString();
    const blr = getCityDefaults('Bengaluru');
    const mum = getCityDefaults('Mumbai');

    const demoUsers = [
      {
        id: 'u_demo_veg',
        email: 'demo@twiggy.in',
        name: 'Aarav Sharma',
        city: blr.city,
        address: blr.defaultAddress,
        lat: blr.lat,
        lng: blr.lng,
        diet: 'veg',
        allergens: ['peanut'],
        default_budget: 500,
      },
      {
        id: 'u_demo_jain',
        email: 'jain@twiggy.in',
        name: 'Diya Mehta',
        city: mum.city,
        address: mum.defaultAddress,
        lat: mum.lat,
        lng: mum.lng,
        diet: 'jain',
        allergens: ['gluten'],
        default_budget: 600,
      },
    ];

    const insertUser = db.prepare(`
      INSERT OR IGNORE INTO users (
        id, email, password_hash, password_salt, name, city, address, lat, lng,
        diet, allergens_json, default_budget, is_eval_user, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
    `);

    for (const u of demoUsers) {
      const { hash, salt } = hashPassword('twiggy123');
      const res = insertUser.run(
        u.id,
        u.email,
        hash,
        salt,
        u.name,
        u.city,
        u.address,
        u.lat,
        u.lng,
        u.diet,
        JSON.stringify(u.allergens),
        u.default_budget,
        now
      );
      if (Number(res.changes) > 0) demoUsersSeeded++;
    }

    // Seed 2 past delivered orders for demo@twiggy.in so preference memory works out of the box
    const existingOrders = db.prepare('SELECT COUNT(*) as c FROM orders WHERE user_id = ?').get('u_demo_veg') as {
      c: number;
    };
    if (existingOrders.c === 0) {
      const safeDish = db
        .prepare(
          `SELECT d.*, r.name as rname FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
           WHERE r.city = 'Bengaluru' AND r.is_open = 1 AND d.veg_type = 'veg'
             AND d.allergens_json NOT LIKE '%peanut%' AND d.restaurant_id = 'R001'
           ORDER BY d.rating DESC LIMIT 1`
        )
        .get() as any;

      if (safeDish) {
        const orderId = 'ORD-DEMO01';
        const confId = 'conf_demo_seed_01';
        const pastTime = new Date(Date.now() - 86400_000 * 2).toISOString();
        const items = [
          {
            dish_id: safeDish.id,
            restaurant_id: safeDish.restaurant_id,
            name: safeDish.name,
            quantity: 1,
            unit_price: safeDish.price,
            line_total: safeDish.price,
            veg_type: safeDish.veg_type,
            jain_friendly: Boolean(safeDish.jain_friendly),
            spice_level: safeDish.spice_level,
            allergens: JSON.parse(safeDish.allergens_json),
            prep_minutes: safeDish.prep_minutes,
            diet_compatible: true,
            allergen_conflicts: [],
          },
        ];
        const subtotal = safeDish.price;
        const deliveryFee = subtotal >= 499 ? 0 : 29;
        const tax = Math.round(subtotal * 0.05);
        const total = subtotal + deliveryFee + tax;

        db.prepare(
          `INSERT OR IGNORE INTO orders (
            id, user_id, restaurant_id, restaurant_name, confirmation_id, status, items_json,
            subtotal, delivery_fee, tax, total, eta_minutes, delivery_address,
            rider_name, rider_phone, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, 'DELIVERED', ?, ?, ?, ?, ?, 24, ?, 'Rohan K.', '+91 98450 11223', ?, ?)`
        ).run(
          orderId,
          'u_demo_veg',
          safeDish.restaurant_id,
          safeDish.rname,
          confId,
          JSON.stringify(items),
          subtotal,
          deliveryFee,
          tax,
          total,
          blr.defaultAddress,
          pastTime,
          pastTime
        );
        db.prepare(
          `INSERT INTO order_events (order_id, status, message, created_at) VALUES (?, 'DELIVERED', 'Order delivered safely. Enjoy your meal!', ?)`
        ).run(orderId, pastTime);
      }
    }
  }

  return {
    restaurantsSeeded: restaurants.length,
    dishesSeeded: dishes.length,
    demoUsersSeeded,
  };
}
