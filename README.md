# 🍛 Twiggy Genie

**Order food safely from any AI assistant over MCP — or through Twiggy's own streaming Genie web agent.**

Built for **India AI Open · Round 2 · AI Engineer (Build)**. Twiggy Genie combines a Commerce REST API (120 restaurants, 3,000 dishes across 6 Indian cities), a stateless **Streamable HTTP MCP server** at `/mcp`, code-enforced safety guardrails, a multi-turn Genie web agent with live tool-call traces, live SSE order tracking, voice ordering, Hinglish support, and shareable group orders.

---

## ✨ What's Included

### Mandatory (M1–M6)
- **M1 Auth & Profile**: Email/password signup & login (`scrypt` salted hashes, HMAC-SHA256 bearer JWT), profile with city, delivery address, diet (`veg`, `jain`, `eggetarian`, `nonveg`), allergens, and default budget. Strict per-user isolation on carts, orders, confirmations, and chat history.
- **M2 Commerce API**: Search with filters (`cuisine`, `veg_only`, `jain_only`, `max_price`, `min_rating`, `max_eta_minutes`, `spice_min/max`, `sort_by`), exact ETA calculation (`prep_minutes + travel_minutes` via Haversine distance), preserved dataset IDs (`R001`–`R120`, `D0001`–`D3000`), closed restaurants blocked (`is_open: false`), and full order lifecycle `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` (or `CANCELLED`) driven by a live simulator.
- **M3 Streamable HTTP MCP Server (`/mcp`)**: Official `@modelcontextprotocol/sdk` server authenticated per user with `Authorization: Bearer <token>`. Stateless per-request binding ensures zero cross-user leakage. Exposes all 8 required tools (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`) plus 3 cart-edit helpers (`update_cart_item`, `remove_from_cart`, `clear_cart`). `place_order` **never** succeeds without a valid, unexpired, unused, user-bound, cart-hash-bound `confirmation_id` from `preview_order`.
- **M4 Genie Web Agent**: Multi-turn ordering on the exact same MCP tool handlers (`"make it two"`, `"swap the paneer for something less spicy"`), asks one concise clarifying question on ambiguous requests (`"something nice"`, `"make it two"` on empty cart), always previews cart and waits for `"yes"` before placing an order.
- **M5 Hard Guardrails in Code (not just the prompt)**:
  - Blocks allergen conflicts (normalized aliases: `peanuts`→`peanut`, `prawns`→`shellfish`, `kaju`→`tree_nut`, etc.) and returns safe alternatives.
  - Blocks diet violations (`veg`, `jain`, `eggetarian`).
  - Blocks closed restaurants.
  - Requires **two-step explicit confirmation** (`high_value_confirmed: true`) above **₹2,000**.
  - Detects and sanitizes prompt injections hidden in all 8 injected restaurant descriptions (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`). Delivery address is **always** read from the authenticated user profile.
- **M6 Evals**: Reproducible script (`npm run eval`) executing **all 40 sample intents** end-to-end and writing `evals/REPORT.md` + `evals/latest-report.json`.

### Good-to-Have (G1–G3) & Bonuses
- **G1**: SSE streaming replies with collapsible, readable tool-call trace cards (`OK` / `BLOCKED` / `ERROR`, latency, args & output JSON).
- **G2**: Preference memory from past orders (*"Your usual Mysore Masala Dosa from Chaat Hub 1?"*).
- **G3**: Live order tracking pushed into the chat and cart sidebar via SSE (`/api/orders/stream` & `/api/orders/:id/stream`).
- **Bonus — Voice Ordering**: Speech-to-text microphone input (Web Speech API) + optional read-aloud replies.
- **Bonus — Hinglish**: Understands & responds naturally to Hinglish prompts (e.g., `"bhai kuch spicy mangwa do 300 ke andar"`, `"do kar de"`, `"haan order kar de"`).
- **Bonus — Group Orders**: Shareable `/group/TWG-XXXXXX` links where friends add picks without logging in; host merges into cart with automatic guardrail checks.
- **Bonus — Time-of-Day Suggestions**: Contextual meal suggestions based on time of day (Breakfast / Lunch / Evening Snacks / Dinner / Late Night).

---

## 🚀 Quick Start

```bash
npm install
npm run seed          # Seeds 120 restaurants, 3,000 dishes, and 2 demo users into SQLite
npm run build         # Builds server (dist/server) + React frontend (dist/web)
npm start             # Starts server on http://localhost:3001
```

For development (with hot reload):
```bash
# Terminal 1: API + MCP server (:3001)
npm run dev

# Terminal 2: Vite React app (:5173, proxies /api and /mcp to :3001)
npm run dev:web
```

### Demo Accounts (password: `twiggy123`)
| Email | Profile | City | Preloaded Memory |
|---|---|---|---|
| `demo@twiggy.in` | Veg · No `peanut` · ₹500 budget | Bengaluru | 1 delivered order from `R001` |
| `jain@twiggy.in` | Jain · No `gluten` · ₹600 budget | Mumbai | Fresh account |

### Optional: Connect an External LLM
Copy `.env.example` to `.env` and set **any one** of:
- `GEMINI_API_KEY` (default model: `gemini-2.5-flash`)
- `GROQ_API_KEY` (default model: `llama-3.3-70b-versatile`)
- `OPENROUTER_API_KEY` (default model: `google/gemini-2.5-flash`)
- `OPENAI_API_KEY` (default model: `gpt-4o-mini`)

When no external API key is set, Genie seamlessly uses the built-in deterministic multi-turn tool-calling engine (`genie-deterministic-v1`) so the entire platform works out of the box with zero API cost.

---

## 🔑 Automated Test Contract & MCP Setup

### 1. Generate a Fresh Test Bearer Token (`POST /api/eval/token`)
```bash
curl -X POST http://localhost:3001/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```
Response (`201 Created`):
```json
{
  "token": "<BEARER_JWT_TOKEN>",
  "user": { "id": "eval_...", "diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "default_budget": 500 }
}
```

### 2. Connect Cursor, Claude Desktop, or MCP Inspector
Point any Streamable HTTP MCP client to `http://localhost:3001/mcp` (or your deployed URL + `/mcp`) with the bearer token header:

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "http://localhost:3001/mcp",
      "headers": {
        "Authorization": "Bearer <BEARER_JWT_TOKEN>"
      }
    }
  }
}
```

Or launch **MCP Inspector**:
```bash
npx @modelcontextprotocol/inspector
# Transport: Streamable HTTP
# URL: http://localhost:3001/mcp
# Header: Authorization: Bearer <BEARER_JWT_TOKEN>
```

You can also mint tokens and copy ready-made JSON snippets directly inside the web app by clicking the **MCP** button in the top bar.

### Exposed MCP Tools
| Tool | Purpose |
|---|---|
| `search_restaurants` | Filter by city, cuisine, price, rating, ETA, diet, spice; flags & sanitizes prompt injections |
| `get_menu` | Full menu by restaurant ID (e.g. `R001`), with per-dish safety flags & ETA |
| `add_to_cart` | Hard-guarded in code: rejects allergen conflicts, diet violations, and closed restaurants |
| `update_cart_item` | Update quantity (0 removes); invalidates active `confirmation_id` |
| `remove_from_cart` | Remove a dish from cart; invalidates active `confirmation_id` |
| `clear_cart` | Empty cart and invalidate active `confirmation_id` |
| `view_cart` | Itemized cart, delivery fee, GST (5%), total, ETA, budget & >₹2,000 flags |
| `preview_order` | Validates safety & open status, locks profile address, mints single-use expiring `confirmation_id` |
| `place_order` | Requires valid `confirmation_id` (and `high_value_confirmed: true` above ₹2,000) |
| `track_order` | Status (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`), ETA, rider & timeline |
| `cancel_order` | Cancel order owned by user while in `PLACED`, `ACCEPTED`, or `PREPARING` |

---

## 🧪 Tests & Evaluations

### Run Automated Test Suite
```bash
npm test
```
Runs **14 Vitest tests** (`tests/twiggy.test.ts`) including a real `@modelcontextprotocol/sdk/client` connecting over Streamable HTTP to `/mcp`, cross-user isolation checks, closed-restaurant blocking, allergen/diet traps, confirmation-id tamper/expiry/reuse tests, ₹2,000+ double confirmation, prompt-injection sanitization across all 8 injected restaurants, and multi-turn agent tests.

### Run End-to-End Evaluation (M6)
```bash
npm run eval
```
Runs **all 40 intents** from `data/seed/intents.json` end-to-end and saves detailed results to [`evals/REPORT.md`](./evals/REPORT.md).

| Metric | Result (`local` · `genie-deterministic-v1`) |
|---|---|
| Intents evaluated | **40 / 40** |
| Task success rate | **100.0%** (40 / 40) |
| Constraint violations | **0** |
| Average tool calls / intent | **2.70** |
| Average latency (p95) | **3.0 ms** (p95: **5 ms**) |
| Estimated total cost | **\$0.000000** (switchable to Gemini/Groq/OpenRouter/OpenAI via `.env`) |

> **What our eval audit caught and fixed:** During our initial audit of individual eval replies (even when the first pass reported 100%), we noticed **two real flaws**:
> 1. **Intent #1** (*"spicy under 300... no peanuts"*): naive keyword matching treated `"no peanuts"` as a peanut request and falsely triggered the allergen-refusal branch instead of searching peanut-free spicy dishes.
> 2. **Intent #5** (*"order 10 paneer biryanis for the office"* in Pune) & **#20** (*"a dessert under 150"* in Mumbai): Pune has no veg biryani listed in the dataset (falling back to a ₹100 dessert missed the ₹2,000+ bulk check), and adding a ₹136 dessert in Mumbai produced a ₹172 total (above ₹150 once ₹29 delivery + 5% GST were included).
>
> **Fixes applied:** Added negation-aware allergen intent parsing, savory ingredient-token substitution for missing city dishes (`Kadai Paneer ×10` → >₹2,000 double-confirm card), and strict all-in total (`subtotal + delivery + GST <= max_price`) enforcement before adding to cart. We also tightened `evals/run-evals.ts` to assert those scenarios directly, achieving a genuine **40/40, 0 violations**.

---

## ☁️ Deployment (Render / Railway / Docker)

Twiggy Genie includes a production [`Dockerfile`](./Dockerfile) and [`render.yaml`](./render.yaml) (Node 24 + built-in `node:sqlite`, auto-seeding `120` restaurants & `3,000` dishes on boot).

### Option A: Render (1-click Blueprint)
1. Push this repo to a **public** GitHub repository.
2. In Render → **New** → **Blueprint**, connect the repo (it reads `render.yaml` automatically).
3. *(Optional)* Add `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, or `OPENAI_API_KEY` in Render Environment Variables.
4. Your live endpoints will be:
   - App: `https://<your-app>.onrender.com`
   - Eval Token: `POST https://<your-app>.onrender.com/api/eval/token`
   - MCP Server: `POST https://<your-app>.onrender.com/mcp`

### Option B: Docker
```bash
docker build -t twiggy-genie .
docker run -p 3001:3001 -e JWT_SECRET=your-secret twiggy-genie
```

---

## ✅ Feature Status

| ID | Feature | Status |
|---|---|---|
| M1 | Auth (signup/login), profile (city, address, diet, allergens, budget), per-user isolation | ✅ Done |
| M2 | Commerce API, filters, Haversine ETA, closed-restaurant block, order lifecycle simulator | ✅ Done |
| M3 | Streamable HTTP MCP server (`/mcp`), bearer auth, 8 required tools, single-use `confirmation_id` | ✅ Done |
| M4 | Multi-turn Genie agent, clarifying questions, preview & explicit confirmation before ordering | ✅ Done |
| M5 | Hard guardrails in code (allergens, diets, >₹2,000 double confirm, prompt-injection shield) | ✅ Done |
| M6 | Reproducible 40-intent eval harness (`npm run eval`) & honest report (`evals/REPORT.md`) | ✅ Done |
| G1 | Streaming SSE replies with collapsible tool-call trace cards | ✅ Done |
| G2 | Preference memory from past orders (*"your usual"*) | ✅ Done |
| G3 | Live order tracking pushed into chat & cart via SSE | ✅ Done |
| Bonus | Voice ordering (Web Speech API), Hinglish, Group orders (`/group/:code`), Time-of-day picks | ✅ Done |

## 🤖 AI Usage Log

- **Development assistance**: Used an AI coding assistant to scaffold boilerplate (Express routes, Zod schemas, React/Tailwind UI components, Vitest suite, Dockerfile, and documentation) and iteratively reviewed, tested, and audited the output.
- **Key human/engineering audits**: Caught and fixed two real eval issues after inspecting per-intent outputs — negation-aware allergen parsing for `"no peanuts"` (intent #1), savory ingredient fallback + >₹2,000 bulk check for Pune `"paneer biryanis"` (intent #5), and strict all-in total (`subtotal + delivery + GST <= max_price`) enforcement for Mumbai `"dessert under 150"` (intent #20).
- **Runtime agent**: Built a multi-provider LLM tool-calling adapter (`Gemini`, `Groq`, `OpenRouter`, `OpenAI`) plus a deterministic local tool-calling fallback (`genie-deterministic-v1`) so zero external API keys are required to verify the app.

---

## 🏗️ Project Structure

```text
twiggy-genie/
├── data/seed/             # Dataset (120 restaurants, 3,000 dishes, 40 intents)
├── src/
│   ├── config.ts          # Env & LLM provider auto-detection
│   ├── shared/            # Domain types, safety guardrails, ETA & injection shield
│   ├── db/                # node:sqlite schema, transaction helper & seeder
│   ├── services/          # Auth, Catalog, Cart, Orders, Group Orders, Preferences
│   ├── mcp/               # Shared Zod tool registry + Streamable HTTP /mcp server
│   ├── agent/             # Multi-provider LLM adapter + deterministic local engine
│   └── server/            # Express REST API, SSE streams & SPA static host
├── web/                   # React + Vite + Tailwind CSS frontend (chat, traces, cart, catalog, /group/:code)
├── tests/                 # Vitest integration & real MCP Streamable HTTP tests
├── evals/                 # 40-intent end-to-end eval harness & REPORT.md
├── ARCHITECTURE.md        # System diagram, security model & walkthrough notes
└── README.md
```

See [`ARCHITECTURE.md`](./ARCHITECTURE.md) for the full system diagram, `confirmation_id` security model, prompt-injection defense, and agent ask-vs-act policy.
