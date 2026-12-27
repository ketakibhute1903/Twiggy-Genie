import { config, detectActiveLlmProvider } from './config.js';
import { getDb } from './db/database.js';
import { seedDatabase } from './db/seed.js';
import { createApp } from './server/app.js';

const db = getDb();
const counts = db.prepare(`SELECT COUNT(*) as c FROM restaurants`).get() as { c: number };
if (counts.c === 0) {
  const seeded = seedDatabase(db);
  console.log(
    `[Twiggy] Auto-seeded ${seeded.restaurantsSeeded} restaurants & ${seeded.dishesSeeded} dishes.`
  );
} else {
  // Ensure demo users exist even on existing DB
  seedDatabase(db, { seedDemoUsers: true });
}

const app = createApp();
const llm = detectActiveLlmProvider();

app.listen(config.port, () => {
  console.log(`
  🍛 Twiggy Genie Server running on http://localhost:${config.port}
  ──────────────────────────────────────────────────────────
  • Health:      http://localhost:${config.port}/api/health
  • Eval Token:  POST http://localhost:${config.port}/api/eval/token
  • MCP Server:  POST http://localhost:${config.port}/mcp (Streamable HTTP)
  • LLM Mode:    ${llm.provider} (${llm.model})
  `);
});
