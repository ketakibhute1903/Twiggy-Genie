import express, { type Request, type Response, type NextFunction } from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { z } from 'zod';
import { config, detectActiveLlmProvider } from '../config.js';
import { getDb } from '../db/database.js';
import {
  authenticateBearer,
  createEvalUserAndToken,
  loginUser,
  ServiceError,
  signupUser,
  updateUserProfile,
} from '../services/authService.js';
import { getRestaurantMenu, searchRestaurants } from '../services/catalogService.js';
import {
  addToCart,
  clearCart,
  getCartSummary,
  updateCartItemQuantity,
} from '../services/cartService.js';
import {
  cancelOrder,
  getOrderById,
  listUserOrders,
  orderEventsBus,
  placeOrder,
  previewOrder,
} from '../services/orderService.js';
import {
  addGroupOrderItem,
  createGroupOrder,
  getGroupOrder,
  listUserGroupOrders,
  mergeGroupOrderToCart,
} from '../services/groupOrderService.js';
import { getUserPreferencesMemory } from '../services/preferenceService.js';
import { handleMcpRequest } from '../mcp/server.js';
import { clearChatHistory, loadChatHistory, runGenieChatTurn } from '../agent/genieAgent.js';
import type { OrderRecord, UserProfile } from '../shared/types.js';

declare global {
  namespace Express {
    interface Request {
      user?: UserProfile;
    }
  }
}

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  try {
    // Allow token query param ONLY for EventSource SSE streams where custom headers aren't supported
    const authHeader =
      req.headers.authorization ||
      (typeof req.query.token === 'string' && req.path.endsWith('/stream')
        ? `Bearer ${req.query.token}`
        : undefined);
    req.user = authenticateBearer(authHeader);
    next();
  } catch (err: any) {
    const status = err instanceof ServiceError ? err.httpStatus : 401;
    res.status(status).json({
      error: {
        code: err?.code || 'UNAUTHORIZED',
        message: err?.message || 'Unauthorized',
      },
    });
  }
}

function handleError(res: Response, err: any): void {
  if (err instanceof ServiceError) {
    res.status(err.httpStatus).json({
      error: { code: err.code, message: err.message, details: err.details },
    });
    return;
  }
  if (err?.name === 'ZodError') {
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: err.issues?.map((i: any) => `${i.path.join('.')}: ${i.message}`).join('; ') || err.message,
      },
    });
    return;
  }
  console.error('[API Error]', err);
  res.status(500).json({
    error: { code: 'INTERNAL_ERROR', message: err?.message || 'Internal server error' },
  });
}

export function createApp() {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  // Health & runtime info
  app.get('/api/health', (_req, res) => {
    const db = getDb();
    const restaurants = (db.prepare(`SELECT COUNT(*) as c FROM restaurants`).get() as any).c;
    const dishes = (db.prepare(`SELECT COUNT(*) as c FROM dishes`).get() as any).c;
    const llm = detectActiveLlmProvider();
    res.json({
      status: 'ok',
      service: 'twiggy-genie',
      version: '1.0.0',
      catalog: { restaurants, dishes },
      mcp_endpoint: '/mcp',
      eval_token_endpoint: '/api/eval/token',
      llm,
      high_value_threshold_inr: config.highValueThresholdInr,
    });
  });

  // =========================================================================
  // REQUIRED CONTRACT: POST /api/eval/token
  // Creates a fresh user with the given profile and returns { token, user }
  // =========================================================================
  app.post('/api/eval/token', (req, res) => {
    try {
      const schema = z.object({
        diet: z.string().optional().default('veg'),
        allergens: z.array(z.string()).optional().default([]),
        city: z.string().optional().default('Bengaluru'),
        budget: z.number().positive().optional().default(500),
        address: z.string().optional(),
        lat: z.number().optional(),
        lng: z.number().optional(),
        name: z.string().optional(),
      });
      const parsed = schema.parse(req.body || {});
      const { user, token } = createEvalUserAndToken(parsed);
      res.status(201).json({ token, user });
    } catch (err) {
      handleError(res, err);
    }
  });

  // =========================================================================
  // REQUIRED CONTRACT: /mcp (Streamable HTTP MCP server, Bearer token auth)
  // =========================================================================
  app.all('/mcp', (req, res) => {
    void handleMcpRequest(req, res);
  });

  // =========================================================================
  // Auth & Profile
  // =========================================================================
  app.post('/api/auth/signup', (req, res) => {
    try {
      const schema = z.object({
        email: z.string().email(),
        password: z.string().min(6),
        name: z.string().min(1),
        city: z.string().optional(),
        address: z.string().optional(),
        diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']).optional(),
        allergens: z.array(z.string()).optional(),
        default_budget: z.number().positive().optional(),
      });
      const parsed = schema.parse(req.body);
      const result = signupUser(parsed);
      res.status(201).json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/auth/login', (req, res) => {
    try {
      const schema = z.object({
        email: z.string().email(),
        password: z.string().min(1),
      });
      const parsed = schema.parse(req.body);
      const result = loginUser(parsed.email, parsed.password);
      res.json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.get('/api/profile', requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  app.patch('/api/profile', requireAuth, (req, res) => {
    try {
      const schema = z.object({
        name: z.string().min(1).optional(),
        city: z.string().optional(),
        address: z.string().optional(),
        lat: z.number().optional(),
        lng: z.number().optional(),
        diet: z.string().optional(),
        allergens: z.array(z.string()).optional(),
        default_budget: z.number().positive().optional(),
      });
      const parsed = schema.parse(req.body);
      const user = updateUserProfile(req.user!.id, parsed);
      res.json({ user });
    } catch (err) {
      handleError(res, err);
    }
  });

  // =========================================================================
  // Catalog (Restaurants & Menus)
  // =========================================================================
  app.get('/api/restaurants', requireAuth, (req, res) => {
    try {
      const q = req.query;
      const result = searchRestaurants(req.user!, {
        query: typeof q.query === 'string' ? q.query : undefined,
        city: typeof q.city === 'string' ? q.city : undefined,
        cuisine: typeof q.cuisine === 'string' ? q.cuisine : undefined,
        max_price: q.max_price ? Number(q.max_price) : undefined,
        min_rating: q.min_rating ? Number(q.min_rating) : undefined,
        max_eta_minutes: q.max_eta_minutes ? Number(q.max_eta_minutes) : undefined,
        veg_only: q.veg_only === 'true',
        jain_only: q.jain_only === 'true',
        spice_min: q.spice_min !== undefined ? Number(q.spice_min) : undefined,
        spice_max: q.spice_max !== undefined ? Number(q.spice_max) : undefined,
        include_closed: q.include_closed === 'true',
        limit: q.limit ? Number(q.limit) : 12,
        sort_by:
          typeof q.sort_by === 'string' && ['rating', 'eta', 'price', 'distance'].includes(q.sort_by)
            ? (q.sort_by as any)
            : undefined,
      });
      res.json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.get('/api/restaurants/:id/menu', requireAuth, (req, res) => {
    try {
      const q = req.query;
      const result = getRestaurantMenu(req.user!, String(req.params.id), {
        query: typeof q.query === 'string' ? q.query : undefined,
        max_price: q.max_price ? Number(q.max_price) : undefined,
        spice_min: q.spice_min !== undefined ? Number(q.spice_min) : undefined,
        spice_max: q.spice_max !== undefined ? Number(q.spice_max) : undefined,
        veg_only: q.veg_only === 'true',
        jain_only: q.jain_only === 'true',
        safe_only: q.safe_only === 'true',
      });
      res.json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  // =========================================================================
  // Cart
  // =========================================================================
  app.get('/api/cart', requireAuth, (req, res) => {
    res.json({ cart: getCartSummary(req.user!) });
  });

  app.post('/api/cart/items', requireAuth, (req, res) => {
    try {
      const schema = z.object({
        dish_id: z.string().min(1),
        quantity: z.number().int().min(1).max(50).optional().default(1),
        notes: z.string().max(200).optional(),
        replace_cart: z.boolean().optional().default(false),
      });
      const parsed = schema.parse(req.body);
      const cart = addToCart(req.user!, parsed);
      res.status(201).json({ cart });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.patch('/api/cart/items/:dishId', requireAuth, (req, res) => {
    try {
      const schema = z.object({
        quantity: z.number().int().min(0).max(50),
      });
      const parsed = schema.parse(req.body);
      const cart = updateCartItemQuantity(req.user!, String(req.params.dishId), parsed.quantity);
      res.json({ cart });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.delete('/api/cart/items/:dishId', requireAuth, (req, res) => {
    try {
      const cart = updateCartItemQuantity(req.user!, String(req.params.dishId), 0);
      res.json({ cart });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.delete('/api/cart', requireAuth, (req, res) => {
    res.json({ cart: clearCart(req.user!) });
  });

  // =========================================================================
  // Orders + SSE live tracking (G3)
  // =========================================================================
  app.post('/api/orders/preview', requireAuth, (req, res) => {
    try {
      res.json(previewOrder(req.user!));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/orders', requireAuth, (req, res) => {
    try {
      const schema = z.object({
        confirmation_id: z.string().min(1),
        high_value_confirmed: z.boolean().optional().default(false),
      });
      const parsed = schema.parse(req.body);
      const order = placeOrder(req.user!, parsed);
      res.status(201).json({ order });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.get('/api/orders', requireAuth, (req, res) => {
    res.json({ orders: listUserOrders(req.user!) });
  });

  app.get('/api/orders/stream', requireAuth, (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const send = (order: OrderRecord) => {
      res.write(`event: order_update\ndata: ${JSON.stringify(order)}\n\n`);
    };

    const listener = (order: OrderRecord) => send(order);
    const channel = `user:${req.user!.id}`;
    orderEventsBus.on(channel, listener);
    res.write(`event: connected\ndata: ${JSON.stringify({ user_id: req.user!.id })}\n\n`);

    req.on('close', () => {
      orderEventsBus.off(channel, listener);
    });
  });

  app.get('/api/orders/:id', requireAuth, (req, res) => {
    try {
      res.json({ order: getOrderById(req.user!, String(req.params.id)) });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.get('/api/orders/:id/stream', requireAuth, (req, res) => {
    try {
      const orderId = String(req.params.id);
      const initial = getOrderById(req.user!, orderId);

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      res.write(`event: order_update\ndata: ${JSON.stringify(initial)}\n\n`);

      const listener = (order: OrderRecord) => {
        res.write(`event: order_update\ndata: ${JSON.stringify(order)}\n\n`);
        if (order.status === 'DELIVERED' || order.status === 'CANCELLED') {
          res.write(`event: done\ndata: ${JSON.stringify({ order_id: order.id, status: order.status })}\n\n`);
        }
      };
      const channel = `order:${orderId}`;
      orderEventsBus.on(channel, listener);

      req.on('close', () => {
        orderEventsBus.off(channel, listener);
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/orders/:id/cancel', requireAuth, (req, res) => {
    try {
      const reason = typeof req.body?.reason === 'string' ? req.body.reason : 'Cancelled by user';
      const order = cancelOrder(req.user!, String(req.params.id), reason);
      res.json({ order });
    } catch (err) {
      handleError(res, err);
    }
  });

  // =========================================================================
  // Preference Memory (G2) & Security Audit Log
  // =========================================================================
  app.get('/api/preferences', requireAuth, (req, res) => {
    res.json(getUserPreferencesMemory(req.user!));
  });

  app.get('/api/security-audit', requireAuth, (req, res) => {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT id, event_type, detail, created_at FROM security_audit_log
         WHERE user_id = ? ORDER BY id DESC LIMIT 30`
      )
      .all(req.user!.id);
    res.json({ events: rows });
  });

  // =========================================================================
  // Bonus: Group Orders (shareable link where friends add items)
  // =========================================================================
  app.get('/api/group-orders', requireAuth, (req, res) => {
    res.json({ groups: listUserGroupOrders(req.user!) });
  });

  app.post('/api/group-orders', requireAuth, (req, res) => {
    try {
      const schema = z.object({
        title: z.string().max(80).optional(),
        restaurant_id: z.string().optional(),
      });
      const parsed = schema.parse(req.body || {});
      res.status(201).json({ group: createGroupOrder(req.user!, parsed) });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Public read & friend item-add via shared link code
  app.get('/api/group-orders/:code', (req, res) => {
    try {
      const group = getGroupOrder(String(req.params.code));
      const db = getDb();
      const restRows = group.restaurant_id
        ? db.prepare(`SELECT id, name, cuisine, city, rating, is_open FROM restaurants WHERE id = ?`).all(group.restaurant_id)
        : db.prepare(`SELECT id, name, cuisine, city, rating, is_open FROM restaurants WHERE LOWER(city) = LOWER(?) AND is_open = 1 LIMIT 8`).all(group.city);
      const dishRows = group.restaurant_id
        ? db.prepare(`SELECT id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens_json, price, rating FROM dishes WHERE restaurant_id = ? ORDER BY rating DESC LIMIT 20`).all(group.restaurant_id)
        : [];
      res.json({
        group,
        restaurants: restRows,
        dishes: (dishRows as any[]).map((d) => ({
          ...d,
          jain_friendly: Boolean(d.jain_friendly),
          allergens: JSON.parse(d.allergens_json || '[]'),
        })),
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/group-orders/:code/items', (req, res) => {
    try {
      const schema = z.object({
        member_name: z.string().min(1).max(40),
        dish_id: z.string().min(1),
        quantity: z.number().int().min(1).max(20).optional().default(1),
      });
      const parsed = schema.parse(req.body);
      res.status(201).json({ group: addGroupOrderItem(String(req.params.code), parsed) });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/group-orders/:code/merge', requireAuth, (req, res) => {
    try {
      const merged = mergeGroupOrderToCart(req.user!, String(req.params.code));
      const cart = getCartSummary(req.user!);
      res.json({ ...merged, cart });
    } catch (err) {
      handleError(res, err);
    }
  });

  // =========================================================================
  // Genie Streaming Chat (SSE) — G1
  // =========================================================================
  app.get('/api/chat/history', requireAuth, (req, res) => {
    res.json({ messages: loadChatHistory(req.user!.id) });
  });

  app.post('/api/chat/reset', requireAuth, (req, res) => {
    clearChatHistory(req.user!.id);
    res.json({ ok: true });
  });

  app.post('/api/chat', requireAuth, async (req, res) => {
    const schema = z.object({
      message: z.string().min(1).max(2000),
    });
    let parsed: { message: string };
    try {
      parsed = schema.parse(req.body);
    } catch (err) {
      handleError(res, err);
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const writeEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      await runGenieChatTurn(req.user!, parsed.message, {
        onEvent: (evt) => writeEvent(evt.type, evt.data),
      });
    } catch (err: any) {
      writeEvent('error', { message: err?.message || 'Agent error' });
    } finally {
      res.end();
    }
  });

  // Serve built React SPA in production
  const webDist = path.resolve(process.cwd(), 'dist/web');
  if (fs.existsSync(webDist)) {
    app.use(express.static(webDist));
    app.use((req, res, next) => {
      if (req.path.startsWith('/api/') || req.path === '/mcp') {
        next();
        return;
      }
      res.sendFile(path.join(webDist, 'index.html'));
    });
  }

  return app;
}
