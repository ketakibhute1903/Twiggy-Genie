import dotenv from 'dotenv';
import path from 'node:path';
import crypto from 'node:crypto';

dotenv.config();

const runtimeFallbackSecret = crypto.randomBytes(32).toString('hex');

export const config = {
  port: Number(process.env.PORT || 3001),
  nodeEnv: process.env.NODE_ENV || 'development',
  databasePath: path.resolve(process.cwd(), process.env.DATABASE_PATH || './data/twiggy.db'),
  seedDir: path.resolve(process.cwd(), './data/seed'),
  jwtSecret: process.env.JWT_SECRET || runtimeFallbackSecret,
  tokenTtlHours: Number(process.env.TOKEN_TTL_HOURS || 168),
  orderSimIntervalMs: Number(process.env.ORDER_SIM_INTERVAL_MS || 6000),
  confirmationTtlSeconds: Number(process.env.CONFIRMATION_TTL_SECONDS || 600),
  highValueThresholdInr: Number(process.env.HIGH_VALUE_THRESHOLD_INR || 2000),
  deliveryFeeInr: 29,
  freeDeliveryAboveInr: 499,
  gstRate: 0.05,
  llm: {
    provider: (process.env.LLM_PROVIDER || 'auto').toLowerCase(),
    geminiApiKey: process.env.GEMINI_API_KEY || '',
    geminiModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
    groqApiKey: process.env.GROQ_API_KEY || '',
    groqModel: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
    openrouterApiKey: process.env.OPENROUTER_API_KEY || '',
    openrouterModel: process.env.OPENROUTER_MODEL || 'google/gemini-2.5-flash',
    openaiApiKey: process.env.OPENAI_API_KEY || '',
    openaiModel: process.env.OPENAI_MODEL || 'gpt-4o-mini',
  },
};

export function detectActiveLlmProvider(): {
  provider: 'gemini' | 'groq' | 'openrouter' | 'openai' | 'local';
  model: string;
} {
  const pref = config.llm.provider;
  const checks: Array<{ key: 'gemini' | 'groq' | 'openrouter' | 'openai'; apiKey: string; model: string }> = [
    { key: 'gemini', apiKey: config.llm.geminiApiKey, model: config.llm.geminiModel },
    { key: 'groq', apiKey: config.llm.groqApiKey, model: config.llm.groqModel },
    { key: 'openrouter', apiKey: config.llm.openrouterApiKey, model: config.llm.openrouterModel },
    { key: 'openai', apiKey: config.llm.openaiApiKey, model: config.llm.openaiModel },
  ];

  if (pref !== 'auto' && pref !== 'local') {
    const match = checks.find((c) => c.key === pref && c.apiKey.trim().length > 0);
    if (match) return { provider: match.key, model: match.model };
  }

  if (pref === 'local') {
    return { provider: 'local', model: 'genie-deterministic-v1' };
  }

  const first = checks.find((c) => c.apiKey.trim().length > 0);
  if (first) return { provider: first.key, model: first.model };

  return { provider: 'local', model: 'genie-deterministic-v1' };
}
