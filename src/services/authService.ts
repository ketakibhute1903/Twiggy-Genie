import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { config } from '../config.js';
import { getDb } from '../db/database.js';
import { hashPassword, verifyPassword } from '../db/seed.js';
import { getCityDefaults, normalizeAllergens, normalizeCity, normalizeDiet } from '../shared/safety.js';
import type { Diet, UserProfile } from '../shared/types.js';

export class ServiceError extends Error {
  public readonly code: string;
  public readonly httpStatus: number;
  public readonly details?: Record<string, unknown>;

  constructor(code: string, message: string, httpStatus = 400, details?: Record<string, unknown>) {
    super(message);
    this.name = 'ServiceError';
    this.code = code;
    this.httpStatus = httpStatus;
    this.details = details;
  }
}

export function logSecurityEvent(
  eventType: string,
  detail: string,
  userId?: string | null,
  db: DatabaseSync = getDb()
): void {
  try {
    db.prepare(
      `INSERT INTO security_audit_log (user_id, event_type, detail, created_at) VALUES (?, ?, ?, ?)`
    ).run(userId ?? null, eventType, detail, new Date().toISOString());
  } catch {
    // Non-fatal logging failure
  }
}

function b64urlEncode(input: string | Buffer): string {
  return Buffer.from(input).toString('base64url');
}

function b64urlDecode(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf8');
}

export function signAuthToken(userId: string): string {
  const header = b64urlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const nowSec = Math.floor(Date.now() / 1000);
  const exp = nowSec + config.tokenTtlHours * 3600;
  const payload = b64urlEncode(JSON.stringify({ sub: userId, iat: nowSec, exp }));
  const data = `${header}.${payload}`;
  const sig = crypto.createHmac('sha256', config.jwtSecret).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifyAuthToken(token: string): { userId: string } {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new ServiceError('INVALID_TOKEN', 'Malformed authentication token.', 401);
  }
  const [header, payload, sig] = parts;
  const data = `${header}.${payload}`;
  const expectedSig = crypto.createHmac('sha256', config.jwtSecret).update(data).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new ServiceError('INVALID_TOKEN', 'Invalid authentication token signature.', 401);
  }
  let parsed: { sub?: string; exp?: number };
  try {
    parsed = JSON.parse(b64urlDecode(payload));
  } catch {
    throw new ServiceError('INVALID_TOKEN', 'Invalid token payload.', 401);
  }
  if (!parsed.sub || typeof parsed.sub !== 'string') {
    throw new ServiceError('INVALID_TOKEN', 'Token missing subject.', 401);
  }
  if (parsed.exp && Math.floor(Date.now() / 1000) > parsed.exp) {
    throw new ServiceError('TOKEN_EXPIRED', 'Authentication token has expired.', 401);
  }
  return { userId: parsed.sub };
}

function rowToUserProfile(row: any): UserProfile {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    city: row.city,
    address: row.address,
    lat: Number(row.lat),
    lng: Number(row.lng),
    diet: normalizeDiet(row.diet),
    allergens: JSON.parse(row.allergens_json || '[]'),
    default_budget: Number(row.default_budget),
    is_eval_user: Boolean(row.is_eval_user),
    created_at: row.created_at,
  };
}

export function getUserById(userId: string, db: DatabaseSync = getDb()): UserProfile {
  const row = db.prepare(`SELECT * FROM users WHERE id = ?`).get(userId);
  if (!row) {
    throw new ServiceError('USER_NOT_FOUND', 'User account not found.', 401);
  }
  return rowToUserProfile(row);
}

export function authenticateBearer(authHeader?: string | null, db: DatabaseSync = getDb()): UserProfile {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new ServiceError('UNAUTHORIZED', 'Missing Authorization: Bearer <token> header.', 401);
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    throw new ServiceError('UNAUTHORIZED', 'Empty bearer token.', 401);
  }
  const { userId } = verifyAuthToken(token);
  return getUserById(userId, db);
}

export function signupUser(
  input: {
    email: string;
    password: string;
    name: string;
    city?: string;
    address?: string;
    lat?: number;
    lng?: number;
    diet?: Diet | string;
    allergens?: string[];
    default_budget?: number;
  },
  db: DatabaseSync = getDb()
): { user: UserProfile; token: string } {
  const email = input.email.trim().toLowerCase();
  if (!email.includes('@')) {
    throw new ServiceError('VALIDATION_ERROR', 'Please provide a valid email address.', 400);
  }
  if (!input.password || input.password.length < 6) {
    throw new ServiceError('VALIDATION_ERROR', 'Password must be at least 6 characters.', 400);
  }
  const existing = db.prepare(`SELECT id FROM users WHERE email = ?`).get(email);
  if (existing) {
    throw new ServiceError('EMAIL_EXISTS', 'An account with this email already exists.', 409);
  }

  const defaults = getCityDefaults(input.city || 'Bengaluru');
  const id = `u_${crypto.randomBytes(8).toString('hex')}`;
  const { hash, salt } = hashPassword(input.password);
  const now = new Date().toISOString();
  const diet = normalizeDiet(input.diet);
  const allergens = normalizeAllergens(input.allergens);
  const budget = Math.max(50, Math.round(Number(input.default_budget ?? 500)));

  db.prepare(
    `INSERT INTO users (
      id, email, password_hash, password_salt, name, city, address, lat, lng,
      diet, allergens_json, default_budget, is_eval_user, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
  ).run(
    id,
    email,
    hash,
    salt,
    input.name.trim() || 'Twiggy Foodie',
    defaults.city,
    input.address?.trim() || defaults.defaultAddress,
    input.lat ?? defaults.lat,
    input.lng ?? defaults.lng,
    diet,
    JSON.stringify(allergens),
    budget,
    now
  );

  const user = getUserById(id, db);
  return { user, token: signAuthToken(user.id) };
}

export function loginUser(
  emailRaw: string,
  password: string,
  db: DatabaseSync = getDb()
): { user: UserProfile; token: string } {
  const email = emailRaw.trim().toLowerCase();
  const row = db.prepare(`SELECT * FROM users WHERE email = ?`).get(email) as any;
  if (!row || !verifyPassword(password, row.password_hash, row.password_salt)) {
    throw new ServiceError('INVALID_CREDENTIALS', 'Invalid email or password.', 401);
  }
  const user = rowToUserProfile(row);
  return { user, token: signAuthToken(user.id) };
}

export function createEvalUserAndToken(
  input: {
    diet?: string;
    allergens?: string[];
    city?: string;
    budget?: number;
    address?: string;
    lat?: number;
    lng?: number;
    name?: string;
  },
  db: DatabaseSync = getDb()
): { user: UserProfile; token: string } {
  const defaults = getCityDefaults(input.city || 'Bengaluru');
  const id = `eval_${crypto.randomBytes(8).toString('hex')}`;
  const email = `${id}@eval.twiggy.local`;
  const { hash, salt } = hashPassword(crypto.randomBytes(16).toString('hex'));
  const diet = normalizeDiet(input.diet || 'veg');
  const allergens = normalizeAllergens(input.allergens || []);
  const budget =
    input.budget !== undefined && Number.isFinite(Number(input.budget))
      ? Math.max(1, Math.round(Number(input.budget)))
      : 500;
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO users (
      id, email, password_hash, password_salt, name, city, address, lat, lng,
      diet, allergens_json, default_budget, is_eval_user, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
  ).run(
    id,
    email,
    hash,
    salt,
    input.name?.trim() || `Eval User (${diet})`,
    normalizeCity(defaults.city),
    input.address?.trim() || defaults.defaultAddress,
    input.lat ?? defaults.lat,
    input.lng ?? defaults.lng,
    diet,
    JSON.stringify(allergens),
    budget,
    now
  );

  const user = getUserById(id, db);
  return { user, token: signAuthToken(user.id) };
}

export function updateUserProfile(
  userId: string,
  patch: {
    name?: string;
    city?: string;
    address?: string;
    lat?: number;
    lng?: number;
    diet?: string;
    allergens?: string[];
    default_budget?: number;
  },
  db: DatabaseSync = getDb()
): UserProfile {
  const current = getUserById(userId, db);
  const cityChanged = patch.city && normalizeCity(patch.city) !== current.city;
  const cityDefaults = getCityDefaults(patch.city || current.city);

  const nextName = patch.name !== undefined ? patch.name.trim() || current.name : current.name;
  const nextCity = cityDefaults.city;
  const nextAddress =
    patch.address !== undefined
      ? patch.address.trim() || cityDefaults.defaultAddress
      : cityChanged
        ? cityDefaults.defaultAddress
        : current.address;
  const nextLat = patch.lat !== undefined ? patch.lat : cityChanged ? cityDefaults.lat : current.lat;
  const nextLng = patch.lng !== undefined ? patch.lng : cityChanged ? cityDefaults.lng : current.lng;
  const nextDiet = patch.diet !== undefined ? normalizeDiet(patch.diet) : current.diet;
  const nextAllergens =
    patch.allergens !== undefined ? normalizeAllergens(patch.allergens) : current.allergens;
  const nextBudget =
    patch.default_budget !== undefined
      ? Math.max(50, Math.round(Number(patch.default_budget)))
      : current.default_budget;

  db.prepare(
    `UPDATE users SET name = ?, city = ?, address = ?, lat = ?, lng = ?, diet = ?, allergens_json = ?, default_budget = ? WHERE id = ?`
  ).run(
    nextName,
    nextCity,
    nextAddress,
    nextLat,
    nextLng,
    nextDiet,
    JSON.stringify(nextAllergens),
    nextBudget,
    userId
  );

  // Invalidate any pending confirmation if profile safety/address changed
  db.prepare(
    `DELETE FROM order_confirmations WHERE user_id = ? AND used_at IS NULL`
  ).run(userId);

  return getUserById(userId, db);
}
