/** Shopping UI helpers: no model-supplied ID, price or diet label is trusted. */
export type FoodType = "veg" | "egg" | "nonveg";
export type RecommendationDish = {
  id: string;
  name: string;
  price: number;
  veg_type: FoodType;
  delivery: { etaMinutes: number };
};
export type RecommendationRestaurant = {
  id: string;
  name: string;
  dishes: RecommendationDish[];
};

const foodTypes = new Set<unknown>(["veg", "egg", "nonveg"]);

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function dishFrom(value: unknown): RecommendationDish | undefined {
  const dish = record(value);
  const delivery = record(dish?.delivery);
  if (!dish || typeof dish.id !== "string" || !dish.id.trim() ||
      typeof dish.name !== "string" || !dish.name.trim() ||
      typeof dish.price !== "number" || !Number.isSafeInteger(dish.price) || dish.price < 0 ||
      !foodTypes.has(dish.veg_type) ||
      typeof delivery?.etaMinutes !== "number" || !Number.isFinite(delivery.etaMinutes) ||
      delivery.etaMinutes < 0) return undefined;
  return {
    id: dish.id, name: dish.name, price: dish.price,
    veg_type: dish.veg_type as FoodType,
    delivery: { etaMinutes: delivery.etaMinutes },
  };
}

function restaurantFrom(value: unknown, menuDishes?: unknown): RecommendationRestaurant | undefined {
  const restaurant = record(value);
  if (!restaurant || typeof restaurant.id !== "string" || !restaurant.id.trim() ||
      typeof restaurant.name !== "string" || !restaurant.name.trim() ||
      restaurant.is_open === false) return undefined;
  const dishes = menuDishes ?? restaurant.dishes;
  if (!Array.isArray(dishes)) return undefined;
  return {
    id: restaurant.id, name: restaurant.name,
    dishes: dishes.flatMap(value => {
      const dish = dishFrom(value);
      return dish ? [dish] : [];
    }),
  };
}

/** Only successful search_restaurants/get_menu structured content is usable. */
function catalogueBatch(value: unknown): RecommendationRestaurant[] | undefined {
  const result = record(value);
  if (result?.success !== true) return undefined;
  if (Array.isArray(result.restaurants)) return result.restaurants.flatMap(value =>
    restaurantFrom(value) ?? [],
  );
  if (Array.isArray(result.dishes)) {
    const menu = restaurantFrom(result.restaurant, result.dishes);
    return menu ? [menu] : [];
  }
  return undefined;
}

const normalize = (text: string) => text.normalize("NFKC").toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const boundaryOccurrences = (text: string, phrase: string): number[] => {
  if (!phrase) return [];
  const padded = ` ${text} `;
  const token = ` ${phrase} `;
  const indexes: number[] = [];
  for (let index = padded.indexOf(token); index >= 0;
       index = padded.indexOf(token, index + token.length - 1)) {
    indexes.push(index);
  }
  return indexes;
};

type Candidate = { restaurant: RecommendationRestaurant; dish: RecommendationDish };
type Mention = { start: number; end: number; candidate: Candidate };
const noFoodReply = /\b(?:no (?:matching|suitable|available|eligible) (?:food|dishes|items|restaurants|options|matches)|no (?:dishes|items|restaurants|options|matches) (?:were found|found|match|are available|available)|nothing match(?:es|ed)|(?:could(?:n't| not)|can(?:not|'t)|unable to|did(?:n't| not)) (?:find|retrieve|fetch|locate)|(?:request could not finish|request failed|temporarily rate limited|tool limit))\b/i;

function selectUnique(candidates: Candidate[], restaurantId: string | undefined, prices: number[]) {
  let choices = [...new Map(candidates.map(candidate => [candidate.dish.id, candidate])).values()];
  if (restaurantId) choices = choices.filter(candidate => candidate.restaurant.id === restaurantId);
  if (prices.length) choices = choices.filter(candidate => prices.includes(candidate.dish.price));
  return choices.length === 1 ? choices[0] : undefined;
}

/**
 * Turn model mentions into addable dishes from the current turn's trusted catalogue results.
 * Full names win over substrings; shortened variant names are resolved only if unambiguous.
 * If a reply provides a price, an inconsistent catalogue price never earns an Add button.
 */
export function recommendationsForReply(
  final: string,
  batches: unknown[],
  options: { fallback?: boolean } = {},
): RecommendationRestaurant[] {
  if (!final.trim() || noFoodReply.test(final.replace(/[’‘]/g, "'"))) return [];
  const results = batches.flatMap(value => {
    const batch = catalogueBatch(value);
    return batch ? [batch] : [];
  });
  const candidates = new Map<string, Candidate>();
  const restaurants = new Map<string, RecommendationRestaurant>();
  for (const batch of results) for (const restaurant of batch) {
    restaurants.set(restaurant.id, restaurant);
    for (const dish of restaurant.dishes) candidates.set(dish.id, {restaurant, dish});
  }
  const selected = new Map<string, RecommendationRestaurant>();
  const add = ({restaurant, dish}: Candidate) => {
    const group = selected.get(restaurant.id) ?? {id: restaurant.id, name: restaurant.name, dishes: []};
    if (!group.dishes.some(value => value.id === dish.id)) group.dishes.push(dish);
    selected.set(restaurant.id, group);
  };

  let currentRestaurant: string | undefined;
  let hadMention = false;
  for (const line of final.split(/\r?\n|;/)) {
    const text = normalize(line);
    if (!text) {
      currentRestaurant = undefined;
      continue;
    }
    const named = [...restaurants.values()].filter(restaurant =>
      boundaryOccurrences(text, normalize(restaurant.name)).length > 0,
    );
    // A single named restaurant on a list/heading line identifies its following dishes.
    if (named.length === 1) currentRestaurant = named[0].id;
    if (named.length > 1) currentRestaurant = undefined;
    const matches: Mention[] = [];
    for (const candidate of candidates.values()) {
      const full = normalize(candidate.dish.name);
      const core = normalize(candidate.dish.name.replace(/\s*\([^()]+\)\s*$/, ""));
      for (const alias of new Set([full, core])) {
        if (alias.length < 3) continue;
        for (const start of boundaryOccurrences(text, alias)) {
          matches.push({ start, end: start + alias.length, candidate });
        }
      }
    }
    // Prefer the longest name across overlapping ranges, without choosing one arbitrary variant.
    const longest = matches.filter(match => !matches.some(other =>
      other.start <= match.start && other.end >= match.end &&
      (other.start < match.start || other.end > match.end),
    ));
    const spans = new Map<string, Mention[]>();
    for (const match of longest) {
      const key = `${match.start}:${match.end}`;
      const group = spans.get(key) ?? [];
      group.push(match);
      spans.set(key, group);
    }
    if (spans.size) hadMention = true;
    const prices = [...line.matchAll(/(?:₹|\bINR\s*|\bRs\.?\s*)(\s*\d[\d,]*)/gi)]
      .map(match => ({
        at: normalize(line.slice(0, match.index)).length,
        price: Number(match[1].replace(/[,\s]/g, "")),
      }));
    const groups = [...spans.values()].sort((a, b) => a[0].start - b[0].start);
    for (const [index, group] of groups.entries()) {
      const {start, end} = group[0];
      const nextStart = groups[index + 1]?.[0].start ?? Infinity;
      const nearby = groups.length === 1 ? prices : prices.filter(price =>
        price.at >= end && price.at < nextStart,
      );
      // Never borrow another dish's listed price when multiple suggestions share a line.
      if (nearby.length > 1) continue;
      const localNames = named.flatMap(restaurant =>
        boundaryOccurrences(text, normalize(restaurant.name))
          .filter(at => at < start).map(at => ({id:restaurant.id, at})),
      ).sort((a, b) => b.at - a.at);
      const choice = selectUnique(group.map(match => match.candidate),
        localNames[0]?.id ?? currentRestaurant, nearby.map(price => price.price));
      if (choice) add(choice);
    }
  }

  if (!selected.size && !hadMention && options.fallback &&
      /\b(?:here (?:are|is)|recommend(?:ed|ations?)?|found (?:some|these|the following)|try these|options (?:for you|below))\b/i.test(final)) {
    // A browse-only caller may opt into a small, deterministically grounded selection.
    // Never fall back to earlier batches after a final successful empty lookup.
    for (const restaurant of catalogueBatch(batches.at(-1))?.slice(0, 3) ?? []) {
      for (const dish of restaurant.dishes.slice(0, 3)) add({restaurant, dish});
    }
  }
  return [...selected.values()];
}

/** Exact diet intent, not an ingredient detector. Non-veg is never treated as veg. */
export function explicitFoodType(text: string): FoodType | undefined {
  const normalized = text.normalize("NFKC").toLowerCase().replace(/[‐‑‒–—]/g, "-");
  const pattern = /\b(?:non[\s-]*veg(?:etarian)?|vegetarian|veg|eggetarian|eggs?)\b/g;
  const wanted = new Set<FoodType>();
  for (const match of normalized.matchAll(pattern)) {
    const term = match[0];
    const before = normalized.slice(Math.max(0, (match.index ?? 0) - 36), match.index);
    const after = normalized.slice((match.index ?? 0) + term.length);
    const excluded = /\b(?:no|not|without|avoid|exclude|allergic to|don't want|do not want|don't eat|do not eat)\s+(?:any\s+|only\s+)?$/.test(before) ||
      /^[\s-]*(?:free|allerg(?:y|ies|ic))\b/.test(after);
    if (/^non/.test(term)) {
      if (!excluded) wanted.add("nonveg");
      else wanted.add("veg");
    } else if (/^egg/.test(term)) {
      if (!excluded) wanted.add("egg");
    } else if (!excluded) wanted.add("veg");
  }
  // "Both veg and non-veg" names two categories; do not arbitrarily impose one filter.
  return wanted.size === 1 ? [...wanted][0] : undefined;
}

/** A shopping chat may edit cart only in response to an actual user edit/order request. */
export function isShoppingMutationRequested(text: string): boolean {
  const value = text.normalize("NFKC").toLowerCase().replace(/[’‘]/g, "'").trim();
  if (/\b(?:do not|don't|never|not to|without|no need to|don't want to|do not want to)\s+(?:\w+\s+){0,2}(?:add|remove|delete|clear|empty|order|buy|place|checkout|change|increase|decrease|reduce|update)\b/.test(value)) return false;
  if (/\b(?:how (?:can|do|to|should)|what (?:can|should|could)|which (?:food|item|dish)|recommend (?:\w+\s+){0,6}to)\s+(?:\w+\s+){0,5}(?:add|remove|order|buy|change|update)\b/.test(value)) return false;
  const clauses = value.split(/(?:[.!?;]\s*|\b(?:and|then)\s+)/);
  return clauses.some(raw => {
    const clause = raw.trim()
      .replace(/^(?:ok(?:ay)?|yes|sure)[, ]+/,"")
      .replace(/^(?:please|kindly|now|just)\s+/,"")
      .replace(/^(?:can you|could you|would you|i want to|i would like to|i'd like to|let's)\s+/,"")
      .replace(/^(?:please|kindly|now|just)\s+/,"");
    if (/^order\s+(?:status|history|tracking|details|summary|recommendations?)\b/.test(clause)) return false;
    if (/^(?:add|remove|delete|clear|empty|order|buy|checkout|check out)\b/.test(clause)) return true;
    if (/^(?:put|place)\b.{0,90}\b(?:cart|order)\b/.test(clause)) return true;
    if (/^make (?:it|that)\s+(?:\d+|one|two|three|four|five)\b/.test(clause)) return true;
    if (/^(?:increase|decrease|reduce|update|change)\b/.test(clause) &&
        /\b(?:cart|quantity|quantities|portions?|servings?)\b/.test(clause)) return true;
    return false;
  });
}
