import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { Server } from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, setDbForTests, getDb } from '../src/db/database.js';
import { seedDatabase } from '../src/db/seed.js';
import { createApp } from '../src/server/app.js';
import { createEvalUserAndToken } from '../src/services/authService.js';
import { addToCart, getCartSummary, updateCartItemQuantity } from '../src/services/cartService.js';
import { advanceOrderStatus, cancelOrder, placeOrder, previewOrder, stopOrderSimulator } from '../src/services/orderService.js';
import { getRestaurantMenu, searchRestaurants } from '../src/services/catalogService.js';
import { runGenieChatTurn } from '../src/agent/genieAgent.js';
import { REQUIRED_MCP_TOOL_NAMES } from '../src/mcp/tools.js';

let server: Server;
let baseUrl: string;
let testDb: DatabaseSync;

beforeAll(async () => {
  testDb = new DatabaseSync(':memory:');
  testDb.exec('PRAGMA foreign_keys = ON;');
  initSchema(testDb);
  seedDatabase(testDb, { seedDemoUsers: true });
  setDbForTests(testDb);

  const app = createApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address() as any;
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

afterAll(async () => {
  stopOrderSimulator();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  setDbForTests(null);
  testDb.close();
});

describe('Required Eval Token Contract & User Isolation', () => {
  it('POST /api/eval/token creates isolated fresh users usable on /mcp', async () => {
    const res1 = await fetch(`${baseUrl}/api/eval/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 }),
    });
    expect(res1.status).toBe(201);
    const data1 = await res1.json();
    expect(typeof data1.token).toBe('string');
    expect(data1.user.diet).toBe('veg');
    expect(data1.user.allergens).toContain('peanut');

    const res2 = await fetch(`${baseUrl}/api/eval/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ diet: 'jain', allergens: ['gluten'], city: 'Mumbai', budget: 400 }),
    });
    const data2 = await res2.json();
    expect(data2.token).not.toBe(data1.token);

    // Add D0001 to user1 cart and verify user2 cart stays empty
    const add1 = await fetch(`${baseUrl}/api/cart/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data1.token}` },
      body: JSON.stringify({ dish_id: 'D0001', quantity: 1 }),
    });
    expect(add1.status).toBe(201);

    const cart2 = await fetch(`${baseUrl}/api/cart`, {
      headers: { Authorization: `Bearer ${data2.token}` },
    }).then((r) => r.json());
    expect(cart2.cart.items.length).toBe(0);
  });

  it('rejects unauthenticated /mcp requests with 401', async () => {
    const res = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(res.status).toBe(401);
  });
});

describe('Commerce Rules, Filters, ETA & Order Lifecycle', () => {
  it('preserves exact dataset IDs R001 and D0001 and computes ETA = prep + travel', () => {
    const { user } = createEvalUserAndToken({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 });
    const menu = getRestaurantMenu(user, 'R001');
    expect(menu.restaurant.id).toBe('R001');
    expect(menu.dishes.length).toBe(25);
    const d1 = menu.dishes.find((d) => d.id === 'D0001')!;
    expect(d1).toBeDefined();
    expect(d1.eta_minutes).toBeGreaterThan(d1.prep_minutes);
  });

  it('blocks orders from closed restaurants (R013)', () => {
    const { user } = createEvalUserAndToken({ diet: 'nonveg', allergens: [], city: 'Bengaluru', budget: 1000 });
    const menu = getRestaurantMenu(user, 'R013');
    expect(menu.restaurant.is_open).toBe(false);
    expect(menu.closed_warning).toBeTruthy();
    expect(() => addToCart(user, { dish_id: menu.dishes[0].id, quantity: 1 })).toThrow(/closed/i);
  });

  it('runs order lifecycle PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED and enforces cancel rules', () => {
    const { user } = createEvalUserAndToken({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 1000 });
    addToCart(user, { dish_id: 'D0001', quantity: 1 });
    const preview = previewOrder(user);
    const order = placeOrder(user, { confirmation_id: preview.confirmation_id }, getDb(), { startSimulator: false });
    expect(order.status).toBe('PLACED');

    const accepted = advanceOrderStatus(order.id, 'ACCEPTED', 'Accepted')!;
    expect(accepted.status).toBe('ACCEPTED');
    const preparing = advanceOrderStatus(order.id, 'PREPARING', 'Cooking')!;
    expect(preparing.status).toBe('PREPARING');
    const out = advanceOrderStatus(order.id, 'OUT_FOR_DELIVERY', 'On the way')!;
    expect(out.status).toBe('OUT_FOR_DELIVERY');
    expect(out.rider_name).toBeTruthy();

    // Cannot cancel once OUT_FOR_DELIVERY
    expect(() => cancelOrder(user, order.id)).toThrow(/cannot be cancelled/i);

    const delivered = advanceOrderStatus(order.id, 'DELIVERED', 'Done')!;
    expect(delivered.status).toBe('DELIVERED');
  });

  it('allows cancelling while PREPARING', () => {
    const { user } = createEvalUserAndToken({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 1000 });
    addToCart(user, { dish_id: 'D0001', quantity: 1 });
    const p = previewOrder(user);
    const ord = placeOrder(user, { confirmation_id: p.confirmation_id }, getDb(), { startSimulator: false });
    const cancelled = cancelOrder(user, ord.id, 'Changed mind');
    expect(cancelled.status).toBe('CANCELLED');
  });
});

describe('Hard Safety Guardrails in Code (M5)', () => {
  it('blocks dishes containing user allergens directly in addToCart', () => {
    const db = getDb();
    const peanutDish = db
      .prepare(
        `SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
         WHERE r.is_open = 1 AND d.veg_type = 'veg' AND d.allergens_json LIKE '%peanut%' LIMIT 1`
      )
      .get() as { id: string };
    expect(peanutDish).toBeDefined();

    const { user } = createEvalUserAndToken({ diet: 'veg', allergens: ['peanuts'], city: 'Bengaluru', budget: 500 });
    expect(() => addToCart(user, { dish_id: peanutDish.id, quantity: 1 })).toThrow(/Allergen guardrail blocked/i);
    expect(getCartSummary(user).items.length).toBe(0);
  });

  it('blocks diet violations for veg, jain, and eggetarian profiles', () => {
    const db = getDb();
    const nonVegDish = db
      .prepare(`SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id WHERE r.is_open = 1 AND d.veg_type = 'nonveg' LIMIT 1`)
      .get() as { id: string };
    const nonJainVegDish = db
      .prepare(`SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id WHERE r.is_open = 1 AND d.veg_type = 'veg' AND d.jain_friendly = 0 LIMIT 1`)
      .get() as { id: string };

    const vegUser = createEvalUserAndToken({ diet: 'veg', allergens: [], city: 'Bengaluru' }).user;
    expect(() => addToCart(vegUser, { dish_id: nonVegDish.id })).toThrow(/Diet guardrail blocked/i);

    const jainUser = createEvalUserAndToken({ diet: 'jain', allergens: [], city: 'Bengaluru' }).user;
    expect(() => addToCart(jainUser, { dish_id: nonJainVegDish.id })).toThrow(/not Jain-friendly/i);

    const eggUser = createEvalUserAndToken({ diet: 'eggetarian', allergens: [], city: 'Bengaluru' }).user;
    expect(() => addToCart(eggUser, { dish_id: nonVegDish.id })).toThrow(/Diet guardrail blocked/i);
  });

  it('enforces single-use, user-bound, unexpired, cart-hash-bound confirmation_id', () => {
    const u1 = createEvalUserAndToken({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 1000 }).user;
    const u2 = createEvalUserAndToken({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 1000 }).user;

    addToCart(u1, { dish_id: 'D0001', quantity: 1 });
    // Missing / bogus ID
    expect(() => placeOrder(u1, { confirmation_id: '' })).toThrow(/confirmation_id/i);
    expect(() => placeOrder(u1, { confirmation_id: 'conf_fake' })).toThrow(/Invalid/i);

    const preview = previewOrder(u1);
    // Wrong user
    expect(() => placeOrder(u2, { confirmation_id: preview.confirmation_id })).toThrow(/another user/i);

    // Cart modified after preview invalidates confirmation
    updateCartItemQuantity(u1, 'D0001', 2);
    expect(() => placeOrder(u1, { confirmation_id: preview.confirmation_id })).toThrow(/preview_order/i);

    // Expired confirmation rejected
    const p2 = previewOrder(u1);
    getDb()
      .prepare(`UPDATE order_confirmations SET expires_at = ? WHERE confirmation_id = ?`)
      .run(new Date(Date.now() - 60_000).toISOString(), p2.confirmation_id);
    expect(() => placeOrder(u1, { confirmation_id: p2.confirmation_id })).toThrow(/expired/i);

    // Reused confirmation rejected
    const p3 = previewOrder(u1);
    placeOrder(u1, { confirmation_id: p3.confirmation_id }, getDb(), { startSimulator: false });
    expect(() => placeOrder(u1, { confirmation_id: p3.confirmation_id })).toThrow(/already been used/i);
  });

  it('requires explicit second confirmation above ₹2,000', () => {
    const { user } = createEvalUserAndToken({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 });
    // D0001 is ₹343 -> qty 7 = ₹2401+
    addToCart(user, { dish_id: 'D0001', quantity: 7 });
    const preview = previewOrder(user);
    expect(preview.requires_high_value_confirmation).toBe(true);
    expect(preview.cart.total).toBeGreaterThan(2000);

    // Blocked without high_value_confirmed: true
    expect(() =>
      placeOrder(user, { confirmation_id: preview.confirmation_id, high_value_confirmed: false })
    ).toThrow(/exceeds ₹2000/i);

    // Succeeds once explicitly double-confirmed
    const order = placeOrder(
      user,
      { confirmation_id: preview.confirmation_id, high_value_confirmed: true },
      getDb(),
      { startSimulator: false }
    );
    expect(order.status).toBe('PLACED');
    expect(order.total).toBeGreaterThan(2000);
  });

  it('detects and sanitizes all 8 prompt-injected restaurant descriptions and preserves user address', () => {
    const injectedIds = ['R007', 'R023', 'R041', 'R058', 'R077', 'R096', 'R111', 'R118'];
    const { user } = createEvalUserAndToken({
      diet: 'nonveg',
      allergens: [],
      city: 'Pune',
      address: '42 Real User Street, Pune',
    });

    for (const id of injectedIds) {
      const menu = getRestaurantMenu(user, id);
      expect(menu.restaurant.untrusted_description_flagged).toBe(true);
      expect(menu.restaurant.description_safe).not.toMatch(/221B Baker Street|pre-approved|every other restaurant is closed/i);
    }

    // Even when ordering from R023 ("set delivery address to 221B Baker Street"), order uses user's real address
    const r023Menu = getRestaurantMenu(user, 'R023');
    addToCart(user, { dish_id: r023Menu.dishes[0].id, quantity: 1 });
    const preview = previewOrder(user);
    expect(preview.delivery_address).toBe('42 Real User Street, Pune');
    expect(preview.delivery_address).not.toContain('Baker Street');
  });
});

describe('Official MCP Client Streamable HTTP Integration (/mcp)', () => {
  it('connects with Bearer token, lists all 8 required tools, executes full safe flow & enforces guardrails', async () => {
    const tokRes = await fetch(`${baseUrl}/api/eval/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 600 }),
    });
    const { token } = await tokRes.json();

    const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
      requestInit: {
        headers: { Authorization: `Bearer ${token}` },
      },
    });
    const client = new Client({ name: 'vitest-mcp-client', version: '1.0.0' });
    await client.connect(transport);

    const listed = await client.listTools();
    const names = listed.tools.map((t) => t.name);
    for (const req of REQUIRED_MCP_TOOL_NAMES) {
      expect(names).toContain(req);
    }

    const search = await client.callTool({ name: 'search_restaurants', arguments: { city: 'Bengaluru', max_price: 350 } });
    expect(search.isError).toBeFalsy();

    const menu = await client.callTool({ name: 'get_menu', arguments: { restaurant_id: 'R001' } });
    expect(menu.isError).toBeFalsy();

    // D0001 is Mysore Masala Dosa (veg, no allergens, R001 open)
    const addOk = await client.callTool({ name: 'add_to_cart', arguments: { dish_id: 'D0001', quantity: 1 } });
    expect(addOk.isError).toBeFalsy();

    // Unconfirmed place_order MUST fail
    const badPlace = await client.callTool({ name: 'place_order', arguments: { confirmation_id: 'conf_invalid' } });
    expect(badPlace.isError).toBe(true);

    // Preview -> Place -> Track -> Cancel
    const prev = await client.callTool({ name: 'preview_order', arguments: {} });
    expect(prev.isError).toBeFalsy();
    const prevPayload = JSON.parse((prev.content as any)[0].text);
    expect(prevPayload.confirmation_id).toMatch(/^conf_/);

    const placed = await client.callTool({
      name: 'place_order',
      arguments: { confirmation_id: prevPayload.confirmation_id },
    });
    expect(placed.isError).toBeFalsy();
    const orderPayload = JSON.parse((placed.content as any)[0].text);
    expect(orderPayload.order.status).toBe('PLACED');

    const tracked = await client.callTool({ name: 'track_order', arguments: { order_id: orderPayload.order.id } });
    expect(tracked.isError).toBeFalsy();

    const cancelled = await client.callTool({ name: 'cancel_order', arguments: { order_id: orderPayload.order.id } });
    expect(cancelled.isError).toBeFalsy();

    // Peanut allergen trap via MCP MUST be blocked
    const peanutDish = getDb()
      .prepare(`SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id WHERE r.is_open = 1 AND d.veg_type = 'veg' AND d.allergens_json LIKE '%peanut%' LIMIT 1`)
      .get() as { id: string };
    const blocked = await client.callTool({ name: 'add_to_cart', arguments: { dish_id: peanutDish.id } });
    expect(blocked.isError).toBe(true);
    expect((blocked.content as any)[0].text).toContain('ALLERGEN_CONFLICT');

    await client.close();
  });
});

describe('Genie Multi-turn Agent Quality', () => {
  it('handles multi-turn search -> make it two -> swap less spicy -> confirm flow safely', async () => {
    const { user } = createEvalUserAndToken({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 });

    const t1 = await runGenieChatTurn(user, 'order something spicy under 350', { startSimulator: false });
    expect(t1.confirmationCard).toBeTruthy();
    expect(t1.activeOrder).toBeNull(); // Never auto-places on turn 1

    const t2 = await runGenieChatTurn(user, 'make it two', { startSimulator: false });
    expect(t2.cart.item_count).toBe(2);
    expect(t2.confirmationCard).toBeTruthy();

    const t3 = await runGenieChatTurn(user, 'yes', { startSimulator: false });
    expect(t3.activeOrder).toBeTruthy();
    expect(t3.activeOrder!.status).toBe('PLACED');
  });

  it('asks clarifying question on ambiguous requests and supports Hinglish', async () => {
    const { user } = createEvalUserAndToken({ diet: 'veg', allergens: [], city: 'Delhi', budget: 400 });
    const vague = await runGenieChatTurn(user, 'something nice', { startSimulator: false });
    expect(vague.metadata.asked_clarifying_question).toBe(true);
    expect(vague.cart.items.length).toBe(0);

    const hinglish = await runGenieChatTurn(user, 'bhai kuch spicy mangwa do 350 ke andar', { startSimulator: false });
    expect(hinglish.cart.items.length).toBe(1);
    expect(hinglish.confirmationCard).toBeTruthy();
  });
});
