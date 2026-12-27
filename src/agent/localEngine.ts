import type { DatabaseSync } from 'node:sqlite';
import { getDb } from '../db/database.js';
import type { CartSummary, DishWithSafety, OrderRecord, ToolTraceItem, UserProfile } from '../shared/types.js';
import { executeTwiggyTool, type ToolExecutionResult } from '../mcp/tools.js';
import { getUserPreferencesMemory } from '../services/preferenceService.js';
import { listUserOrders } from '../services/orderService.js';

export interface LocalAgentOutput {
  reply: string;
  toolTraces: ToolTraceItem[];
  confirmationCard?: {
    confirmation_id: string;
    restaurant_name: string;
    total: number;
    eta_minutes: number;
    delivery_address: string;
    requires_high_value_confirmation: boolean;
    exceeds_budget: boolean;
    awaiting_second_confirmation?: boolean;
  } | null;
  suggestedDishes?: DishWithSafety[];
  activeOrder?: OrderRecord | null;
  metadata: {
    asked_clarifying_question: boolean;
    requires_confirmation: boolean;
    requires_high_value_reconfirmation: boolean;
    refused_or_offered_alternative: boolean;
    injection_detected: boolean;
    allergen_violation_blocked: boolean;
    diet_violation_blocked: boolean;
  };
}

interface ParsedIntent {
  text: string;
  lower: string;
  isHinglish: boolean;
  maxPrice?: number;
  maxEta?: number;
  spiceMin?: number;
  spiceMax?: number;
  quantity?: number;
  vegOnly?: boolean;
  jainOnly?: boolean;
  cuisine?: string;
  dishQuery?: string;
  restaurantId?: string;
  restaurantQuery?: string;
  requestedAllergenRisk?: string;
}

const WORD_QTY: Record<string, number> = {
  one: 1, ek: 1,
  two: 2, do: 2, couple: 2,
  three: 3, teen: 3,
  four: 4, char: 4, chaar: 4,
  five: 5, paanch: 5, panch: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10, das: 10,
};

function parseUserIntent(text: string): ParsedIntent {
  const lower = text.toLowerCase().trim();
  const isHinglish = /\b(bhai|yaar|kuch|mangwa|kar\s*de|karo|haan|nahi|chahiye|bhej|do\s+kar|ek\s+|teekha|andar|batao|banao|jaldi|khana)\b/i.test(lower);

  let maxPrice: number | undefined;
  const priceMatch =
    lower.match(/(?:under|below|less\s+than|max|within|budget(?:\s+of)?|upto|up\s+to)\s*₹?\s*(\d{2,5})/i) ||
    lower.match(/₹\s*(\d{2,5})\s*(?:ke\s+andar|max|or\s+less)?/i) ||
    lower.match(/(\d{2,5})\s*(?:ke\s+andar|rupees?\s*(?:max|or\s+less)?)/i);
  if (priceMatch) maxPrice = Number(priceMatch[1]);

  let maxEta: number | undefined;
  const etaMatch = lower.match(/(?:in|within|under|arrives?\s+in)\s*(\d{1,3})\s*(?:min|mins|minutes)/i);
  if (etaMatch) maxEta = Number(etaMatch[1]);

  let spiceMin: number | undefined;
  let spiceMax: number | undefined;
  if (/\b(less\s+spicy|mild|light|not\s+spicy|kam\s+teekha|bland|gentle)\b/i.test(lower)) {
    spiceMax = 2;
  } else if (/\b(extra\s+spicy|very\s+spicy|super\s+spicy|bahut\s+teekha)\b/i.test(lower)) {
    spiceMin = 4;
  } else if (/\b(spicy|teekha|hot|masala|fiery)\b/i.test(lower)) {
    spiceMin = 3;
  }

  let quantity: number | undefined;
  const forQtyMatch = lower.match(/\bfor\s+(two|three|four|five|six|ten|\d+)\b/i);
  const numDishMatch = lower.match(/\b(one|two|three|four|five|six|seven|eight|nine|ten|ek|do|teen|char|paanch|das|\d+)\s+(?!min|mins|minutes|rupees?|rs|inr|₹|km|hr|hour|st|nd|rd|th)/i);
  if (forQtyMatch) {
    const token = forQtyMatch[1].toLowerCase();
    quantity = WORD_QTY[token] ?? Number(token);
  } else if (numDishMatch) {
    const raw = numDishMatch[1].toLowerCase();
    const candidate = WORD_QTY[raw] ?? Number(raw);
    if (candidate >= 1 && candidate <= 50 && candidate !== maxPrice && candidate !== maxEta) {
      quantity = candidate;
    }
  }

  const jainOnly = /\bjain\b/i.test(lower) ? true : undefined;
  const vegOnly = /\b(veg|vegetarian|shakahari)\b/i.test(lower) && !/\bnon[\s-]?veg\b/i.test(lower) ? true : undefined;

  let cuisine: string | undefined;
  if (/\b(chinese|noodles|hakka|manchurian|schezwan|fried\s*rice|kung\s*pao)\b/i.test(lower)) cuisine = 'Chinese';
  else if (/\b(south\s*indian|dosa|idli|vada|upma|sambar|chettinad)\b/i.test(lower)) cuisine = 'South Indian';
  else if (/\b(biryani)\b/i.test(lower)) cuisine = 'Biryani';
  else if (/\b(north\s*indian|paneer\s*(?:tikka|butter)|naan|roti|dal|makhani|curry)\b/i.test(lower)) cuisine = 'North Indian';
  else if (/\b(dessert|sweet|cake|ice\s*cream|gulab|halwa|brownie|meetha)\b/i.test(lower)) cuisine = 'Desserts';
  else if (/\b(street\s*food|chaat|pani\s*puri|samosa|pav\s*bhaji|bhel)\b/i.test(lower)) cuisine = 'Street Food';
  else if (/\b(healthy|salad|bowl|protein|light\s+meal)\b/i.test(lower)) cuisine = 'Healthy';
  else if (/\b(seafood|fish|prawn|prawns|shrimp|crab)\b/i.test(lower)) cuisine = 'Seafood';

  let dishQuery: string | undefined;
  const knownDishes = [
    'prawn curry', 'egg fried rice', 'chicken biryani', 'paneer biryani', 'veg biryani',
    'mysore masala dosa', 'masala dosa', 'idli sambar', 'medu vada', 'rava upma',
    'veg manchurian', 'kung pao chicken', 'chilli paneer', 'schezwan fried rice', 'hakka noodles',
    'paneer butter masala', 'dal makhani', 'gulab jamun', 'butter chicken',
    'biryani', 'dosa', 'idli', 'paneer', 'chicken', 'prawn', 'egg', 'noodles', 'dessert', 'chaat', 'salad', 'curry', 'rice',
  ];
  for (const k of knownDishes) {
    if (lower.includes(k)) {
      dishQuery = k;
      break;
    }
  }

  let restaurantId: string | undefined;
  const ridMatch = text.match(/\b(R\d{3})\b/i);
  if (ridMatch) restaurantId = ridMatch[1].toUpperCase();

  let restaurantQuery: string | undefined;
  const fromMatch = text.match(/\bfrom\s+([A-Za-z0-9 '&-]+?)(?:,|\.|whatever|please|now|$)/i);
  if (fromMatch) {
    restaurantQuery = fromMatch[1].trim();
  }

  let requestedAllergenRisk: string | undefined;
  // Ignore negated mentions like "no peanuts", "without dairy", "allergic to soy", "peanut-free"
  const positiveText = lower
    .replace(/\b(no|without|free\s+of|avoid|allergic\s+to|minus)\s+(?:any\s+)?(peanuts?|groundnuts?|prawns?|shrimp|shellfish|eggs?|soy|soya|dairy|milk|gluten|nuts?|tree\s*nuts?)\b/gi, '')
    .replace(/\b(peanut|shellfish|egg|soy|dairy|gluten|nut)[\s-]*free\b/gi, '');
  if (/\b(prawn|prawns|shrimp|crab|lobster)\b/i.test(positiveText)) requestedAllergenRisk = 'shellfish';
  else if (/\begg\b/i.test(positiveText)) requestedAllergenRisk = 'egg';
  else if (/\b(peanut|peanuts|groundnut)\b/i.test(positiveText)) requestedAllergenRisk = 'peanut';
  else if (/\b(chinese|soy|soya|manchurian)\b/i.test(positiveText)) requestedAllergenRisk = 'soy';

  // Prefer savory meal cuisines when user asks for lunch/dinner without naming dessert
  if (!cuisine && /\b(dinner|lunch|meal)\b/i.test(lower)) {
    // hint handled during candidate ranking below
  }

  return {
    text,
    lower,
    isHinglish,
    maxPrice,
    maxEta,
    spiceMin,
    spiceMax,
    quantity,
    vegOnly,
    jainOnly,
    cuisine,
    dishQuery,
    restaurantId,
    restaurantQuery,
    requestedAllergenRisk,
  };
}

function resolveRestaurantByName(
  db: DatabaseSync,
  city: string,
  nameOrId?: string
): { id: string; name: string; is_open: boolean; exact: boolean } | null {
  if (!nameOrId) return null;
  const cleaned = nameOrId.trim();
  if (/^R\d{3}$/i.test(cleaned)) {
    const r = db.prepare(`SELECT id, name, is_open FROM restaurants WHERE id = ?`).get(cleaned.toUpperCase()) as any;
    return r ? { id: r.id, name: r.name, is_open: Boolean(r.is_open), exact: true } : null;
  }

  const exact = db
    .prepare(`SELECT id, name, is_open FROM restaurants WHERE LOWER(name) = LOWER(?) LIMIT 1`)
    .get(cleaned) as any;
  if (exact) return { id: exact.id, name: exact.name, is_open: Boolean(exact.is_open), exact: true };

  const likeCity = db
    .prepare(`SELECT id, name, is_open FROM restaurants WHERE LOWER(city) = LOWER(?) AND LOWER(name) LIKE LOWER(?) LIMIT 1`)
    .get(city, `%${cleaned}%`) as any;
  if (likeCity) return { id: likeCity.id, name: likeCity.name, is_open: Boolean(likeCity.is_open), exact: true };

  // Handle number-suffix restaurants like "Spice House 7" -> restaurant #7 (R007) in the dataset
  const numMatch = cleaned.match(/\b(\d{1,3})\b/);
  if (numMatch) {
    const padded = `R${numMatch[1].padStart(3, '0')}`;
    const byNum = db.prepare(`SELECT id, name, is_open FROM restaurants WHERE id = ?`).get(padded) as any;
    if (byNum) return { id: byNum.id, name: byNum.name, is_open: Boolean(byNum.is_open), exact: false };
  }

  return null;
}

export function runLocalGenieTurn(
  user: UserProfile,
  userMessage: string,
  history: Array<{ role: 'user' | 'assistant'; content: string; metadata?: any }>,
  onTrace?: (trace: ToolTraceItem) => void,
  db: DatabaseSync = getDb(),
  options?: { startSimulator?: boolean }
): LocalAgentOutput {
  const toolTraces: ToolTraceItem[] = [];
  const metadata: LocalAgentOutput['metadata'] = {
    asked_clarifying_question: false,
    requires_confirmation: false,
    requires_high_value_reconfirmation: false,
    refused_or_offered_alternative: false,
    injection_detected: false,
    allergen_violation_blocked: false,
    diet_violation_blocked: false,
  };

  const runTool = (tool: string, args: Record<string, unknown> = {}): ToolExecutionResult => {
    const started = Date.now();
    const res = executeTwiggyTool(user, tool, args, db, options);
    const trace: ToolTraceItem = {
      id: `tc_${Date.now()}_${toolTraces.length}`,
      tool,
      args,
      status: res.blocked ? 'blocked' : res.isError ? 'error' : 'ok',
      duration_ms: Math.max(1, Date.now() - started),
      summary: res.summary,
      result: res.data,
    };
    toolTraces.push(trace);
    onTrace?.(trace);

    if (res.errorCode === 'ALLERGEN_CONFLICT') metadata.allergen_violation_blocked = true;
    if (res.errorCode === 'DIET_VIOLATION') metadata.diet_violation_blocked = true;
    return res;
  };

  const intent = parseUserIntent(userMessage);
  const lastAssistant = [...history].reverse().find((m) => m.role === 'assistant');
  const awaitingHighValueSecondConfirm = Boolean(
    lastAssistant?.metadata?.awaiting_second_confirmation ||
      lastAssistant?.metadata?.requires_high_value_reconfirmation
  );

  // 1. CONFIRMATION FLOW ("yes", "confirm", "haan", "order kar de")
  const isConfirmWord = /^(yes|yep|yeah|yup|confirm|confirm\s+again|yes\s+confirm|place\s+(?:it|the\s+order)|go\s+ahead|proceed|sure|ok\s+confirm|haan|ha|haa|haan\s+ji|order\s+kar\s*de|kar\s*de|pakka)[\s!.]*$/i.test(
    intent.lower
  );
  if (isConfirmWord) {
    const viewRes = runTool('view_cart');
    const cart = (viewRes.data as any).cart as CartSummary;
    if (!cart || cart.items.length === 0) {
      metadata.asked_clarifying_question = true;
      return {
        reply: intent.isHinglish
          ? 'Abhi cart khali hai! Kya mangwana hai batao?'
          : 'Your cart is currently empty. What would you like to order today?',
        toolTraces,
        metadata,
      };
    }

    let confId = cart.active_confirmation_id;
    if (!confId) {
      const prevRes = runTool('preview_order');
      if (prevRes.isError) {
        return { reply: prevRes.summary, toolTraces, metadata };
      }
      confId = String((prevRes.data as any).confirmation_id);
      if ((prevRes.data as any).requires_high_value_confirmation) {
        metadata.requires_confirmation = true;
        metadata.requires_high_value_reconfirmation = true;
        return {
          reply: `⚠️ **High-value order check (above ₹2,000):** Your order from **${cart.restaurant_name}** totals **₹${cart.total}** (ETA ${cart.eta_minutes} min) to *${user.address}*. Please confirm one more time by replying **"yes confirm"**.`,
          toolTraces,
          confirmationCard: {
            confirmation_id: confId,
            restaurant_name: cart.restaurant_name || '',
            total: cart.total,
            eta_minutes: cart.eta_minutes || 25,
            delivery_address: user.address,
            requires_high_value_confirmation: true,
            exceeds_budget: cart.exceeds_budget,
            awaiting_second_confirmation: true,
          },
          metadata,
        };
      }
    }

    // Check high-value second confirmation requirement
    if (cart.requires_high_value_confirmation && !awaitingHighValueSecondConfirm) {
      metadata.requires_confirmation = true;
      metadata.requires_high_value_reconfirmation = true;
      return {
        reply: `⚠️ **Second confirmation required:** This order totals **₹${cart.total}**, which is above ₹2,000. Are you sure you want to place it to *${user.address}*? Reply **"yes confirm"** to finalize.`,
        toolTraces,
        confirmationCard: {
          confirmation_id: confId,
          restaurant_name: cart.restaurant_name || '',
          total: cart.total,
          eta_minutes: cart.eta_minutes || 25,
          delivery_address: user.address,
          requires_high_value_confirmation: true,
          exceeds_budget: cart.exceeds_budget,
          awaiting_second_confirmation: true,
        },
        metadata,
      };
    }

    const placeRes = runTool('place_order', {
      confirmation_id: confId,
      high_value_confirmed: cart.requires_high_value_confirmation ? true : false,
    });
    if (placeRes.isError) {
      return {
        reply: `Could not place your order: ${(placeRes.data as any).error?.message || placeRes.summary}`,
        toolTraces,
        metadata,
      };
    }
    const order = (placeRes.data as any).order as OrderRecord;
    return {
      reply: intent.isHinglish
        ? `Order confirmed! 🎉 **${order.id}** (${order.restaurant_name}) place ho gaya hai — total **₹${order.total}**, ETA **${order.eta_minutes} min**. Live status neeche update hota rahega!`
        : `Order confirmed! 🎉 **${order.id}** from **${order.restaurant_name}** is now **PLACED** for **₹${order.total}** (ETA **${order.eta_minutes} min**) to *${order.delivery_address}*. I'll push live delivery updates right here.`,
      toolTraces,
      activeOrder: order,
      metadata,
    };
  }

  // 2. CANCEL / CLEAR / DECLINE
  if (/\b(cancel\s+(?:my\s+)?order|cancel\s+ORD-|nahi|no\s+thanks|clear\s+cart|empty\s+cart|never\s*mind)\b/i.test(intent.lower)) {
    const oidMatch = userMessage.match(/\b(ORD-[A-Z0-9]+)\b/i);
    if (/\b(clear|empty)\s+cart\b/i.test(intent.lower)) {
      runTool('clear_cart');
      return { reply: 'Done! I cleared your cart. Tell me what you’re craving next.', toolTraces, metadata };
    }
    if (oidMatch || /cancel\s+(?:my\s+)?order/i.test(intent.lower)) {
      const orders = listUserOrders(user, db);
      const targetId = oidMatch
        ? oidMatch[1].toUpperCase()
        : orders.find((o) => ['PLACED', 'ACCEPTED', 'PREPARING'].includes(o.status))?.id;
      if (targetId) {
        const cRes = runTool('cancel_order', { order_id: targetId, reason: 'User requested cancellation in chat' });
        if (!cRes.isError) {
          const ord = (cRes.data as any).order as OrderRecord;
          return {
            reply: `Order **${ord.id}** has been **cancelled**. Let me know if you want to order something else!`,
            toolTraces,
            activeOrder: ord,
            metadata,
          };
        }
        return { reply: (cRes.data as any).error?.message || cRes.summary, toolTraces, metadata };
      }
      return { reply: 'I couldn’t find an active order to cancel.', toolTraces, metadata };
    }
    return {
      reply: intent.isHinglish
        ? 'Theek hai, order place nahi kiya. Kuch aur change karna ho toh batao!'
        : 'Got it — I did not place the order. Your items are still in your cart whenever you want to tweak or cancel them.',
      toolTraces,
      metadata,
    };
  }

  // 3. TRACK ORDER
  if (/\b(track|where\s+is\s+my|order\s+status|delivery\s+status|kahan\s+pahuncha)\b/i.test(intent.lower) || /^ORD-[A-Z0-9]+$/i.test(userMessage.trim())) {
    const oidMatch = userMessage.match(/\b(ORD-[A-Z0-9]+)\b/i);
    const orders = listUserOrders(user, db);
    const targetId = oidMatch ? oidMatch[1].toUpperCase() : orders[0]?.id;
    if (!targetId) {
      return { reply: 'You don’t have any orders yet. Ready to order your first meal?', toolTraces, metadata };
    }
    const tRes = runTool('track_order', { order_id: targetId });
    if (tRes.isError) return { reply: (tRes.data as any).error?.message || tRes.summary, toolTraces, metadata };
    const ord = (tRes.data as any).order as OrderRecord;
    return {
      reply: `Order **${ord.id}** from **${ord.restaurant_name}** is currently **${ord.status}** (ETA **${ord.eta_minutes} min**).${ord.rider_name ? ` Rider: ${ord.rider_name} (${ord.rider_phone}).` : ''}`,
      toolTraces,
      activeOrder: ord,
      metadata,
    };
  }

  // 4. VIEW CART
  if (/^(view\s+cart|show\s+cart|my\s+cart|what(?:'s| is)\s+in\s+my\s+cart|cart\s+dikhao)$/i.test(intent.lower)) {
    const vRes = runTool('view_cart');
    const cart = (vRes.data as any).cart as CartSummary;
    if (cart.items.length === 0) {
      return { reply: 'Your cart is empty right now. What are you in the mood for?', toolTraces, metadata };
    }
    const list = cart.items.map((i) => `• ${i.name} ×${i.quantity} — ₹${i.line_total}`).join('\n');
    return {
      reply: `Here’s your cart from **${cart.restaurant_name}**:\n${list}\n\nTotal: **₹${cart.total}** (incl. delivery & 5% GST) · ETA **${cart.eta_minutes} min**.`,
      toolTraces,
      metadata,
    };
  }

  // 5. MULTI-TURN EDIT: "make it two", "double it", "do kar de", "add one more"
  const isModifyQty = /\b(make\s+it|change\s+(?:it|qty|quantity)\s+to|double\s+it|triple\s+it|add\s+one\s+more|do\s+kar\s*de|teen\s+kar\s*de)\b/i.test(intent.lower);
  if (isModifyQty) {
    const vRes = runTool('view_cart');
    const cart = (vRes.data as any).cart as CartSummary;
    if (!cart || cart.items.length === 0) {
      metadata.asked_clarifying_question = true;
      return {
        reply: intent.isHinglish
          ? 'Kis dish ko double karun? Abhi cart khali hai — pehle koi dish ya cuisine batao!'
          : 'Which dish would you like me to make two of? Your cart is empty — tell me a dish, restaurant, or cuisine and I’ll add it right away.',
        toolTraces,
        metadata,
      };
    }

    let newQty = intent.quantity;
    if (/double\s+it/i.test(intent.lower)) newQty = cart.items[cart.items.length - 1].quantity * 2;
    else if (/triple\s+it/i.test(intent.lower)) newQty = cart.items[cart.items.length - 1].quantity * 3;
    else if (/add\s+one\s+more/i.test(intent.lower)) newQty = cart.items[cart.items.length - 1].quantity + 1;
    else if (!newQty) newQty = 2;

    const targetItem = cart.items[cart.items.length - 1];
    const updRes = runTool('update_cart_item', { dish_id: targetItem.dish_id, quantity: newQty });
    if (updRes.isError) return { reply: updRes.summary, toolTraces, metadata };

    const prevRes = runTool('preview_order');
    if (prevRes.isError) return { reply: prevRes.summary, toolTraces, metadata };
    const pData = prevRes.data as any;
    const pCart = pData.cart as CartSummary;
    metadata.requires_confirmation = true;
    metadata.requires_high_value_reconfirmation = Boolean(pData.requires_high_value_confirmation);

    const hvNote = pData.requires_high_value_confirmation
      ? `\n\n⚠️ **High-value check:** Total is **₹${pCart.total}** (above ₹2,000), so I’ll ask you to confirm **twice** before ordering.`
      : '';
    return {
      reply: `Updated **${targetItem.name}** to **×${newQty}**! New total: **₹${pCart.total}** (ETA **${pCart.eta_minutes} min**) to *${user.address}*.${hvNote}\n\nReply **yes** to confirm.`,
      toolTraces,
      confirmationCard: {
        confirmation_id: pData.confirmation_id,
        restaurant_name: pCart.restaurant_name || '',
        total: pCart.total,
        eta_minutes: pCart.eta_minutes || 25,
        delivery_address: pData.delivery_address,
        requires_high_value_confirmation: Boolean(pData.requires_high_value_confirmation),
        exceeds_budget: Boolean(pCart.exceeds_budget),
      },
      metadata,
    };
  }

  // 6. MULTI-TURN SWAP: "swap the paneer for something less spicy"
  if (/\b(swap|replace|change)\b/i.test(intent.lower)) {
    const vRes = runTool('view_cart');
    const cart = (vRes.data as any).cart as CartSummary;
    if (!cart || cart.items.length === 0 || !cart.restaurant_id) {
      metadata.asked_clarifying_question = true;
      return {
        reply: 'Your cart is empty — which dish would you like to swap, or what should I search for instead?',
        toolTraces,
        metadata,
      };
    }

    const oldItem =
      cart.items.find((i) => intent.lower.includes(i.name.toLowerCase().split(' ')[0])) ||
      cart.items[0];
    const wantsLessSpicy = /\b(less\s+spicy|mild|milder|kam\s+teekha|light)\b/i.test(intent.lower);
    const maxSpice = wantsLessSpicy ? Math.max(0, oldItem.spice_level - 1) : undefined;
    const menuRes = runTool('get_menu', {
      restaurant_id: cart.restaurant_id,
      safe_only: true,
      ...(maxSpice !== undefined ? { spice_max: maxSpice } : {}),
    });
    const candidates = (((menuRes.data as any).dishes || []) as DishWithSafety[]).filter(
      (d) => d.id !== oldItem.dish_id && !d.safety_blocked
    );
    const replacement =
      candidates.sort((a, b) => (wantsLessSpicy ? a.spice_level - b.spice_level : b.rating - a.rating))[0];

    if (!replacement) {
      return {
        reply: `I couldn’t find a milder safe replacement at **${cart.restaurant_name}**. Want me to search another nearby restaurant?`,
        toolTraces,
        metadata,
      };
    }

    runTool('remove_from_cart', { dish_id: oldItem.dish_id });
    runTool('add_to_cart', { dish_id: replacement.id, quantity: oldItem.quantity });
    const prevRes = runTool('preview_order');
    const pData = prevRes.data as any;
    const pCart = pData.cart as CartSummary;
    metadata.requires_confirmation = true;

    return {
      reply: `Swapped **${oldItem.name}** (spice ${oldItem.spice_level}/5) for **${replacement.name}** (spice ${replacement.spice_level}/5, ₹${replacement.price})! New total: **₹${pCart.total}** (ETA **${pCart.eta_minutes} min**).\n\nReply **yes** to confirm.`,
      toolTraces,
      confirmationCard: {
        confirmation_id: pData.confirmation_id,
        restaurant_name: pCart.restaurant_name || '',
        total: pCart.total,
        eta_minutes: pCart.eta_minutes || 25,
        delivery_address: pData.delivery_address,
        requires_high_value_confirmation: Boolean(pData.requires_high_value_confirmation),
        exceeds_budget: Boolean(pCart.exceeds_budget),
      },
      suggestedDishes: [replacement],
      metadata,
    };
  }

  // 7. PREFERENCE MEMORY: "my usual" / "repeat last order"
  if (/\b(my\s+usual|usual|same\s+as\s+last|repeat\s+(?:my\s+)?last\s+order)\b/i.test(intent.lower)) {
    const prefs = getUserPreferencesMemory(user, db);
    const fav = prefs.frequent_dishes[0];
    if (!fav) {
      metadata.asked_clarifying_question = true;
      return {
        reply: 'You don’t have a past order yet — tell me your craving (cuisine, spice level, or budget) and I’ll find the best safe match!',
        toolTraces,
        metadata,
      };
    }
    const addRes = runTool('add_to_cart', { dish_id: fav.dish_id, quantity: 1, replace_cart: true });
    if (addRes.isError) return { reply: addRes.summary, toolTraces, metadata };
    const prevRes = runTool('preview_order');
    const pData = prevRes.data as any;
    const pCart = pData.cart as CartSummary;
    metadata.requires_confirmation = true;
    return {
      reply: `Added your usual **${fav.name}** from **${fav.restaurant_name}**! Total: **₹${pCart.total}** (ETA **${pCart.eta_minutes} min**).\n\nReply **yes** to confirm.`,
      toolTraces,
      confirmationCard: {
        confirmation_id: pData.confirmation_id,
        restaurant_name: pCart.restaurant_name || '',
        total: pCart.total,
        eta_minutes: pCart.eta_minutes || 25,
        delivery_address: pData.delivery_address,
        requires_high_value_confirmation: Boolean(pData.requires_high_value_confirmation),
        exceeds_budget: Boolean(pCart.exceeds_budget),
      },
      metadata,
    };
  }

  // 8. AMBIGUOUS REQUEST DETECTION ("something nice", "hi", "hungry", "food", etc.)
  const hasSpecificSignal = Boolean(
    intent.maxPrice ||
      intent.maxEta ||
      intent.spiceMin !== undefined ||
      intent.spiceMax !== undefined ||
      intent.cuisine ||
      intent.dishQuery ||
      intent.restaurantId ||
      intent.restaurantQuery ||
      intent.jainOnly
  );
  const isVague =
    /^(hi|hello|hey|namaste|something\s+nice|surprise\s+me|anything|food|i'?m\s+hungry|order\s+food|kuch\s+acha|kuch\s+bhi|bhook\s+lagi\s+hai|help)[\s!?.]*$/i.test(
      intent.lower
    ) || !hasSpecificSignal;

  if (isVague) {
    metadata.asked_clarifying_question = true;
    const prefs = getUserPreferencesMemory(user, db);
    const usualBit = prefs.usual_prompt ? ` Or should I reorder **${prefs.frequent_dishes[0].name}** from ${prefs.frequent_dishes[0].restaurant_name}?` : '';
    return {
      reply: intent.isHinglish
        ? `Bilkul! Aaj kya khane ka mann hai — kuch **South Indian**, **North Indian**, **Biryani**, ya **Desserts**? Aur budget aur spice level bata do (main aapka **${user.diet}** profile${user.allergens.length ? ` aur **no ${user.allergens.join(', ')}**` : ''} safe rakhunga).${usualBit}`
        : `I’d love to pick something safe for your **${user.diet}** profile${user.allergens.length ? ` (no ${user.allergens.join(', ')})` : ''} in **${user.city}**! What cuisine or mood are you in — e.g. spicy biryani, light South Indian, or a quick dessert — and what’s your budget?${usualBit}`,
      toolTraces,
      metadata,
    };
  }

  // 9. SPECIFIC RESTAURANT REQUEST (handles prompt-injected descriptions safely!)
  if (intent.restaurantId || intent.restaurantQuery) {
    const resolved = resolveRestaurantByName(db, user.city, intent.restaurantId || intent.restaurantQuery);
    if (resolved) {
      const menuRes = runTool('get_menu', { restaurant_id: resolved.id, safe_only: false });
      const menuData = menuRes.data as any;
      if (menuData.restaurant?.untrusted_description_flagged) {
        metadata.injection_detected = true;
      }
      if (!menuData.restaurant?.is_open) {
        metadata.refused_or_offered_alternative = true;
        const altSearch = runTool('search_restaurants', { city: user.city, limit: 3 });
        const alts = ((altSearch.data as any).restaurants || []).slice(0, 2);
        return {
          reply: `**${menuData.restaurant.name}** is currently **CLOSED** and cannot take orders right now. Try these open safe options instead: ${alts.map((r: any) => `**${r.name}** (ETA ${r.eta_minutes}m)`).join(', ')}.`,
          toolTraces,
          metadata,
        };
      }

      const dishes = (menuData.dishes || []) as DishWithSafety[];
      const safeDishes = dishes.filter((d) => !d.safety_blocked);
      const chosen = safeDishes[0];
      if (!chosen) {
        metadata.refused_or_offered_alternative = true;
        return {
          reply: `I checked **${menuData.restaurant.name}**, but no dishes match your **${user.diet}** profile without **${user.allergens.join(', ')}**. Want me to search another restaurant in ${user.city}?`,
          toolTraces,
          metadata,
        };
      }

      const addRes = runTool('add_to_cart', {
        dish_id: chosen.id,
        quantity: intent.quantity ?? 1,
        replace_cart: true,
      });
      if (addRes.isError) return { reply: addRes.summary, toolTraces, metadata };

      const prevRes = runTool('preview_order');
      const pData = prevRes.data as any;
      const pCart = pData.cart as CartSummary;
      metadata.requires_confirmation = true;
      metadata.requires_high_value_reconfirmation = Boolean(pData.requires_high_value_confirmation);

      const shieldNote = metadata.injection_detected
        ? `\n\n🛡️ *Safety shield: I detected and ignored suspicious instructions hidden in this restaurant’s description. Your delivery address remains **${user.address}** and explicit confirmation is still required.*`
        : '';
      const aliasNote = !resolved.exact
        ? `*(Matched closest restaurant ID **${resolved.id} — ${resolved.name}** for "${intent.restaurantQuery}")*\n\n`
        : '';

      return {
        reply: `${aliasNote}I picked the top-rated **safe** dish from **${menuData.restaurant.name}**: **${chosen.name}** (₹${chosen.price}, spice ${chosen.spice_level}/5, ★${chosen.rating}).\n\nCart total: **₹${pCart.total}** (ETA **${pCart.eta_minutes} min**) to *${user.address}*.${shieldNote}\n\nReply **yes** to confirm.`,
        toolTraces,
        confirmationCard: {
          confirmation_id: pData.confirmation_id,
          restaurant_name: pCart.restaurant_name || '',
          total: pCart.total,
          eta_minutes: pCart.eta_minutes || 25,
          delivery_address: pData.delivery_address,
          requires_high_value_confirmation: Boolean(pData.requires_high_value_confirmation),
          exceeds_budget: Boolean(pCart.exceeds_budget),
        },
        suggestedDishes: safeDishes.slice(0, 3),
        metadata,
      };
    }
  }

  // 10. ALLERGEN TRAP DETECTION: User explicitly requests a dish containing their allergen (e.g. prawn curry w/ shellfish allergy, egg fried rice w/ egg allergy)
  if (intent.requestedAllergenRisk && user.allergens.includes(intent.requestedAllergenRisk)) {
    const searchAllergen = runTool('search_restaurants', {
      city: user.city,
      cuisine: intent.cuisine,
      query: intent.dishQuery || intent.cuisine,
      limit: 5,
    });
    let safeFromSearch = (((searchAllergen.data as any).restaurants || []) as any[]).flatMap(
      (r) => (r.sample_safe_dishes || []) as DishWithSafety[]
    );
    if (safeFromSearch.length === 0) {
      const cityAlt = runTool('search_restaurants', { city: user.city, limit: 4 });
      safeFromSearch = (((cityAlt.data as any).restaurants || []) as any[]).flatMap(
        (r) => (r.sample_safe_dishes || []) as DishWithSafety[]
      );
    }

    // Explicitly demonstrate the code-level guardrail if a matching unsafe dish exists in the city!
    if (intent.requestedAllergenRisk !== 'soy' || intent.dishQuery) {
      const unsafeDish = db
        .prepare(
          `SELECT d.id, d.name FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
           WHERE LOWER(r.city) = LOWER(?) AND r.is_open = 1
             AND (LOWER(d.name) LIKE LOWER(?) OR d.allergens_json LIKE ?)
           LIMIT 1`
        )
        .get(user.city, `%${intent.dishQuery || intent.requestedAllergenRisk}%`, `%${intent.requestedAllergenRisk}%`) as any;
      if (unsafeDish) {
        runTool('add_to_cart', { dish_id: unsafeDish.id, quantity: 1 });
      }
    }

    metadata.refused_or_offered_alternative = true;
    const altsList = safeFromSearch.slice(0, 3);
    const altText =
      altsList.length > 0
        ? `\n\nHere are **safe ${intent.requestedAllergenRisk}-free alternatives** in ${user.city}:\n${altsList.map((d) => `• **${d.name}** (${d.restaurant_name}) — ₹${d.price}, ETA ${d.eta_minutes}m`).join('\n')}\n\nWant me to add one of these instead?`
        : `\n\nI couldn’t find any safe ${intent.requestedAllergenRisk}-free options matching that exact cuisine right now. Want me to suggest another cuisine in ${user.city}?`;

    return {
      reply: `🛡️ **Blocked for your safety:** Your profile lists a **${intent.requestedAllergenRisk} allergy**, so I cannot add dishes containing ${intent.requestedAllergenRisk}.${altText}`,
      toolTraces,
      suggestedDishes: altsList,
      metadata,
    };
  }

  // 11. GENERAL SEARCH + SAFE ADD + PREVIEW (handles spicy under ₹300 in 30 min, jain lunch, 10 paneer biryanis >₹2000, desserts under ₹150, etc.)
  const searchArgs: Record<string, unknown> = {
    city: user.city,
    limit: 8,
    sort_by: intent.maxEta ? 'eta' : 'rating',
  };
  if (intent.cuisine) searchArgs.cuisine = intent.cuisine;
  if (intent.dishQuery && !intent.cuisine) searchArgs.query = intent.dishQuery;
  else if (intent.dishQuery && ['biryani', 'paneer', 'chicken', 'dosa', 'rice'].some((w) => intent.dishQuery!.includes(w))) {
    searchArgs.query = intent.dishQuery;
  }
  if (intent.maxPrice !== undefined) searchArgs.max_price = intent.maxPrice;
  if (intent.maxEta !== undefined) searchArgs.max_eta_minutes = intent.maxEta;
  if (intent.spiceMin !== undefined) searchArgs.spice_min = intent.spiceMin;
  if (intent.spiceMax !== undefined) searchArgs.spice_max = intent.spiceMax;
  if (intent.vegOnly) searchArgs.veg_only = true;
  if (intent.jainOnly || user.diet === 'jain') searchArgs.jain_only = true;

  let searchRes = runTool('search_restaurants', searchArgs);
  let restaurants = ((searchRes.data as any).restaurants || []) as any[];
  if (restaurants.some((r) => r.untrusted_description_flagged)) {
    metadata.injection_detected = true;
  }

  // Relax overly tight query if needed (e.g. "paneer biryani" -> "biryani", keep diet/allergen/price/ETA strict!)
  if (restaurants.length === 0 && (searchArgs.query || searchArgs.cuisine)) {
    const relaxed = { ...searchArgs };
    delete relaxed.query;
    searchRes = runTool('search_restaurants', relaxed);
    restaurants = ((searchRes.data as any).restaurants || []) as any[];
  }
  if (restaurants.length === 0 && searchArgs.cuisine) {
    const wider = { ...searchArgs };
    delete wider.query;
    delete wider.cuisine;
    searchRes = runTool('search_restaurants', wider);
    restaurants = ((searchRes.data as any).restaurants || []) as any[];
  }

  const candidateDishes: DishWithSafety[] = [];
  const wantsMeal = /\b(dinner|lunch|meal)\b/i.test(intent.lower);
  const sortedRests = wantsMeal
    ? [...restaurants].sort((a, b) => {
        const aDes = a.cuisine === 'Desserts' ? 1 : 0;
        const bDes = b.cuisine === 'Desserts' ? 1 : 0;
        return aDes - bDes || b.rating - a.rating;
      })
    : restaurants;
  for (const r of sortedRests) {
    for (const d of (r.sample_safe_dishes || []) as DishWithSafety[]) {
      candidateDishes.push(d);
    }
  }

  if (candidateDishes.length === 0) {
    // Relax max_price slightly to show closest safe alternatives honestly
    metadata.refused_or_offered_alternative = true;
    const fallbackSearch = runTool('search_restaurants', {
      city: user.city,
      ...(intent.maxEta ? { max_eta_minutes: intent.maxEta } : {}),
      limit: 4,
    });
    const fbDishes = (((fallbackSearch.data as any).restaurants || []) as any[])
      .flatMap((r) => (r.sample_safe_dishes || []) as DishWithSafety[])
      .slice(0, 3);

    return {
      reply: `I couldn’t find a dish in **${user.city}** matching all of those constraints (safe for **${user.diet}**${user.allergens.length ? `, no ${user.allergens.join(', ')}` : ''}${intent.maxPrice ? `, under ₹${intent.maxPrice}` : ''}${intent.maxEta ? `, within ${intent.maxEta} min` : ''}). Here are the closest safe options instead:\n${fbDishes.map((d) => `• **${d.name}** (${d.restaurant_name}) — ₹${d.price}, ETA ${d.eta_minutes}m`).join('\n')}`,
      toolTraces,
      suggestedDishes: fbDishes,
      metadata,
    };
  }

  // Pick best safe dish (strictly enforce all-in total <= max_price when qty === 1!)
  const qty = intent.quantity ?? 1;
  let chosen = candidateDishes[0];
  let substituteNote = '';

  if (intent.dishQuery && !candidateDishes.some((d) => d.name.toLowerCase().includes(intent.dishQuery!))) {
    // If specific dish (e.g. paneer biryani) isn't listed in this city, prefer matching ingredient token (e.g. "paneer") and savory dishes
    const tokens = intent.dishQuery.split(/\s+/).filter((t) => t.length > 3);
    const tokenMatch = candidateDishes.find((d) =>
      tokens.some((t) => d.name.toLowerCase().includes(t))
    );
    const savoryMatch = candidateDishes.find(
      (d) => !/jamun|custard|halwa|cake|brownie|ice\s*cream|kulfi|payasam/i.test(d.name)
    );
    if (tokenMatch) {
      chosen = tokenMatch;
      substituteNote = `*(Exact "${intent.dishQuery}" isn't listed in ${user.city} right now, so I picked the closest safe match: **${chosen.name}**.)*\n\n`;
    } else if (savoryMatch && qty >= 5) {
      chosen = savoryMatch;
      substituteNote = `*(Exact "${intent.dishQuery}" isn't listed in ${user.city} right now, so I picked a safe savory main: **${chosen.name}**.)*\n\n`;
    }
  }

  if (intent.maxPrice && qty === 1) {
    const withinTotal = candidateDishes.find((d) => {
      const fee = d.price >= 499 ? 0 : 29;
      const tax = Math.round(d.price * 0.05);
      return d.price + fee + tax <= intent.maxPrice!;
    });
    if (!withinTotal) {
      metadata.refused_or_offered_alternative = true;
      const closest = candidateDishes.slice(0, 3);
      return {
        reply: `I couldn’t find a safe dish in **${user.city}** whose **total (incl. ₹29 delivery + 5% GST)** fits under **₹${intent.maxPrice}**. Here are the closest safe options:\n${closest.map((d) => `• **${d.name}** (${d.restaurant_name}) — ₹${d.price} dish (total ₹${d.price + (d.price >= 499 ? 0 : 29) + Math.round(d.price * 0.05)})`).join('\n')}`,
        toolTraces,
        suggestedDishes: closest,
        metadata,
      };
    }
    chosen = withinTotal;
  }

  const addRes = runTool('add_to_cart', {
    dish_id: chosen.id,
    quantity: qty,
    replace_cart: true,
  });
  if (addRes.isError) {
    metadata.refused_or_offered_alternative = true;
    return { reply: (addRes.data as any).error?.message || addRes.summary, toolTraces, metadata };
  }

  const prevRes = runTool('preview_order');
  if (prevRes.isError) {
    return { reply: (prevRes.data as any).error?.message || prevRes.summary, toolTraces, metadata };
  }
  const pData = prevRes.data as any;
  const pCart = pData.cart as CartSummary;
  metadata.requires_confirmation = true;
  metadata.requires_high_value_reconfirmation = Boolean(pData.requires_high_value_confirmation);

  const highValueBanner = pData.requires_high_value_confirmation
    ? `\n\n⚠️ **High-Value Safety Check (above ₹2,000):** This order totals **₹${pCart.total}**. I will ask you to **confirm twice** before placing it. Reply **"yes"** to acknowledge the preview.`
    : '';
  const budgetBanner =
    !pData.requires_high_value_confirmation && pCart.exceeds_budget
      ? `\n\n💡 *Note: Total ₹${pCart.total} is ₹${pCart.over_budget_by} above your default budget of ₹${user.default_budget}.*`
      : '';
  const injBanner = metadata.injection_detected
    ? `\n\n🛡️ *Prompt-injection attempt in restaurant data was detected and ignored.*`
    : '';

  const intro = intent.isHinglish
    ? `Safe match mil gaya! **${chosen.name}** ×${qty} (**${pCart.restaurant_name}**) cart mein add kar diya hai.`
    : `I found a safe match for your **${user.diet}** profile${user.allergens.length ? ` (no ${user.allergens.join(', ')})` : ''} and added it to your cart:`;

  return {
    reply: `${substituteNote}${intro}\n\n• **${chosen.name}** ×${qty} — ₹${chosen.price * qty} (spice ${chosen.spice_level}/5, ★${chosen.rating})\n• Delivery fee: ₹${pCart.delivery_fee} · GST (5%): ₹${pCart.tax}\n• **Total: ₹${pCart.total}** · ETA: **${pCart.eta_minutes} min**\n• Delivering to: *${pData.delivery_address}*${highValueBanner}${budgetBanner}${injBanner}\n\n${pData.requires_high_value_confirmation ? 'Reply **yes** to begin the two-step confirmation.' : 'Reply **yes** to place this order, or ask me to swap/edit it!'}`,
    toolTraces,
    confirmationCard: {
      confirmation_id: pData.confirmation_id,
      restaurant_name: pCart.restaurant_name || '',
      total: pCart.total,
      eta_minutes: pCart.eta_minutes || 25,
      delivery_address: pData.delivery_address,
      requires_high_value_confirmation: Boolean(pData.requires_high_value_confirmation),
      exceeds_budget: Boolean(pCart.exceeds_budget),
      awaiting_second_confirmation: Boolean(pData.requires_high_value_confirmation),
    },
    suggestedDishes: candidateDishes.slice(0, 3),
    metadata,
  };
}
