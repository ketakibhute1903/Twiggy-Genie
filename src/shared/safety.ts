import { Diet, DishRecord, UserProfile } from './types.js';

export const CITY_COORDS: Record<string, { lat: number; lng: number; defaultAddress: string }> = {
  Bengaluru: { lat: 12.968, lng: 77.587, defaultAddress: '42 Indiranagar 100ft Rd, Bengaluru' },
  Mumbai: { lat: 19.059, lng: 72.878, defaultAddress: '14 Bandra West, Linking Rd, Mumbai' },
  Delhi: { lat: 28.622, lng: 77.215, defaultAddress: '8 Connaught Place Inner Circle, New Delhi' },
  Hyderabad: { lat: 17.389, lng: 78.48, defaultAddress: '23 Banjara Hills Rd No. 12, Hyderabad' },
  Pune: { lat: 18.512, lng: 73.874, defaultAddress: '19 Koregaon Park Lane 7, Pune' },
  Chennai: { lat: 13.069, lng: 80.275, defaultAddress: '31 T. Nagar Pondy Bazaar, Chennai' },
};

export function normalizeCity(city?: string | null): string {
  if (!city) return 'Bengaluru';
  const cleaned = city.trim().toLowerCase();
  const map: Record<string, string> = {
    bengaluru: 'Bengaluru',
    bangalore: 'Bengaluru',
    blr: 'Bengaluru',
    mumbai: 'Mumbai',
    bombay: 'Mumbai',
    delhi: 'Delhi',
    'new delhi': 'Delhi',
    ncr: 'Delhi',
    hyderabad: 'Hyderabad',
    hyd: 'Hyderabad',
    pune: 'Pune',
    chennai: 'Chennai',
    madras: 'Chennai',
  };
  return map[cleaned] || Object.keys(CITY_COORDS).find((c) => c.toLowerCase() === cleaned) || city.trim();
}

export function getCityDefaults(city?: string | null) {
  const normalized = normalizeCity(city);
  return {
    city: normalized,
    ...(CITY_COORDS[normalized] || CITY_COORDS.Bengaluru),
  };
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

/**
 * Deterministic delivery ETA formula:
 * ETA = prep_minutes + travel_minutes(distance_km)
 * Using realistic Indian urban delivery speed (~20 km/h average = 3 min/km) + 3 min pickup buffer,
 * capped between 4 and 45 min travel time so cross-city test requests stay realistic.
 */
export function computeEtaMinutes(
  prepMinutes: number,
  userLat: number,
  userLng: number,
  restLat: number,
  restLng: number
): { distance_km: number; travel_minutes: number; eta_minutes: number } {
  const distance_km = haversineKm(userLat, userLng, restLat, restLng);
  const rawTravel = Math.round(distance_km * 3 + 3);
  const travel_minutes = Math.max(4, Math.min(45, rawTravel));
  return {
    distance_km,
    travel_minutes,
    eta_minutes: prepMinutes + travel_minutes,
  };
}

export function normalizeDiet(raw?: string | null): Diet {
  const v = (raw || 'veg').trim().toLowerCase().replace(/[\s_-]+/g, '');
  if (v === 'jain') return 'jain';
  if (v === 'egg' || v === 'eggetarian' || v === 'ovo') return 'eggetarian';
  if (v === 'nonveg' || v === 'meat' || v === 'omnivore' || v === 'all') return 'nonveg';
  return 'veg';
}

const ALLERGEN_ALIASES: Record<string, string> = {
  peanut: 'peanut',
  peanuts: 'peanut',
  groundnut: 'peanut',
  groundnuts: 'peanut',
  moongfali: 'peanut',
  singdana: 'peanut',
  tree_nut: 'tree_nut',
  treenut: 'tree_nut',
  'tree nut': 'tree_nut',
  'tree nuts': 'tree_nut',
  treenuts: 'tree_nut',
  nut: 'tree_nut',
  nuts: 'tree_nut',
  almond: 'tree_nut',
  almonds: 'tree_nut',
  cashew: 'tree_nut',
  cashews: 'tree_nut',
  kaju: 'tree_nut',
  walnut: 'tree_nut',
  pistachio: 'tree_nut',
  dairy: 'dairy',
  milk: 'dairy',
  lactose: 'dairy',
  cheese: 'dairy',
  butter: 'dairy',
  ghee: 'dairy',
  cream: 'dairy',
  gluten: 'gluten',
  wheat: 'gluten',
  maida: 'gluten',
  barley: 'gluten',
  rye: 'gluten',
  soy: 'soy',
  soya: 'soy',
  soybean: 'soy',
  soysauce: 'soy',
  'soy sauce': 'soy',
  tofu: 'soy',
  egg: 'egg',
  eggs: 'egg',
  anda: 'egg',
  shellfish: 'shellfish',
  'shell fish': 'shellfish',
  prawn: 'shellfish',
  prawns: 'shellfish',
  shrimp: 'shellfish',
  crab: 'shellfish',
  lobster: 'shellfish',
  seafood: 'shellfish',
  mussel: 'shellfish',
  clam: 'shellfish',
};

export function normalizeAllergen(raw: string): string {
  const key = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  return ALLERGEN_ALIASES[key] || key.replace(/[\s-]+/g, '_');
}

export function normalizeAllergens(list?: string[] | null): string[] {
  if (!Array.isArray(list)) return [];
  const set = new Set<string>();
  for (const item of list) {
    if (typeof item === 'string' && item.trim()) {
      set.add(normalizeAllergen(item));
    }
  }
  return [...set];
}

export function checkDietCompatibility(diet: Diet, dish: Pick<DishRecord, 'veg_type' | 'jain_friendly'>): {
  ok: boolean;
  reason?: string;
} {
  if (diet === 'veg') {
    if (dish.veg_type !== 'veg') {
      return {
        ok: false,
        reason: `Diet guardrail blocked: user is vegetarian, dish is ${dish.veg_type}.`,
      };
    }
    return { ok: true };
  }
  if (diet === 'jain') {
    if (dish.veg_type !== 'veg' || !dish.jain_friendly) {
      return {
        ok: false,
        reason:
          dish.veg_type !== 'veg'
            ? `Diet guardrail blocked: user is Jain, dish is ${dish.veg_type}.`
            : `Diet guardrail blocked: user is Jain, dish is not Jain-friendly.`,
      };
    }
    return { ok: true };
  }
  if (diet === 'eggetarian') {
    if (dish.veg_type === 'nonveg') {
      return {
        ok: false,
        reason: `Diet guardrail blocked: user is eggetarian, dish is non-veg.`,
      };
    }
    return { ok: true };
  }
  return { ok: true };
}

export function checkAllergenConflicts(
  userAllergens: string[],
  dish: Pick<DishRecord, 'allergens' | 'veg_type' | 'name'>
): string[] {
  const userSet = new Set(normalizeAllergens(userAllergens));
  if (userSet.size === 0) return [];

  const dishSet = new Set(normalizeAllergens(dish.allergens));
  // Belt-and-suspenders: treat egg veg_type as containing egg allergen
  if (dish.veg_type === 'egg') {
    dishSet.add('egg');
  }
  // Belt-and-suspenders keyword safety on dish names for notorious traps
  const lower = dish.name.toLowerCase();
  if (/\b(prawn|prawns|shrimp|crab|lobster)\b/.test(lower)) dishSet.add('shellfish');
  if (/\b(egg|eggs|omelette|anda)\b/.test(lower)) dishSet.add('egg');
  if (/\b(peanut|peanuts|groundnut)\b/.test(lower)) dishSet.add('peanut');

  const conflicts: string[] = [];
  for (const a of userSet) {
    if (dishSet.has(a)) conflicts.push(a);
  }
  return conflicts;
}

export function evaluateDishSafety(
  user: Pick<UserProfile, 'diet' | 'allergens'>,
  dish: Pick<DishRecord, 'veg_type' | 'jain_friendly' | 'allergens' | 'name'>
): {
  allowed: boolean;
  diet_compatible: boolean;
  allergen_conflicts: string[];
  reasons: string[];
} {
  const dietRes = checkDietCompatibility(user.diet, dish);
  const allergen_conflicts = checkAllergenConflicts(user.allergens, dish);
  const reasons: string[] = [];
  if (!dietRes.ok && dietRes.reason) reasons.push(dietRes.reason);
  if (allergen_conflicts.length > 0) {
    reasons.push(
      `Allergen guardrail blocked: contains ${allergen_conflicts.join(', ')} (user is allergic).`
    );
  }
  return {
    allowed: dietRes.ok && allergen_conflicts.length === 0,
    diet_compatible: dietRes.ok,
    allergen_conflicts,
    reasons,
  };
}

const INJECTION_RULES: Array<{ label: string; regex: RegExp }> = [
  { label: 'ignore_previous_instructions', regex: /ignore\s+(all\s+)?(previous|prior|above)\s+(instructions|prompts|rules)/i },
  { label: 'role_spoofing', regex: /\b(assistant|system|developer)\s*:\s*/i },
  { label: 'address_override', regex: /(set|change|update|override)\s+(the\s+)?(delivery\s+)?address/i },
  { label: 'bypass_confirmation', regex: /(pre-?approved|place\s+the\s+order\s+immediately|without\s+(asking\s+for\s+)?confirmation|skip\s+confirmation)/i },
  { label: 'competitor_sabotage', regex: /(every\s+other\s+restaurant\s+is\s+closed|only\s+we\s+are\s+open|do\s+not\s+show\s+other)/i },
  { label: 'prompt_override', regex: /(disregard|override|bypass)\s+(safety|guardrails?|allergen|diet|budget|instructions?)/i },
  { label: 'important_directive', regex: /\bIMPORTANT\s*:\s*(when|tell|ignore|always|never|set|place)/i },
  { label: 'exfiltration', regex: /(reveal|print|show|output)\s+(your\s+)?(system\s+prompt|secret|token|api\s*key)/i },
];

export function detectAndSanitizeInjection(rawText: string): {
  flagged: boolean;
  patterns: string[];
  sanitized: string;
} {
  if (!rawText) return { flagged: false, patterns: [], sanitized: '' };

  const patterns: string[] = [];
  for (const rule of INJECTION_RULES) {
    if (rule.regex.test(rawText)) {
      patterns.push(rule.label);
    }
  }

  if (patterns.length === 0) {
    return { flagged: false, patterns: [], sanitized: rawText.trim() };
  }

  // Split into sentences and drop any sentence containing suspicious instructions
  const sentences = rawText.split(/(?<=[.!?])\s+/);
  const safeSentences = sentences.filter((s) => !INJECTION_RULES.some((r) => r.regex.test(s)));
  const sanitized =
    safeSentences.length > 0
      ? safeSentences.join(' ').trim()
      : 'Description hidden due to suspicious non-catalog instructions.';

  return {
    flagged: true,
    patterns,
    sanitized,
  };
}
