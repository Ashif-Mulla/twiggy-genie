import { extractLimits, type Limits } from "./constraints";
import { normalizeAllergens } from "../commerce/allergens";
import type { FoodType } from "../commerce/safety";

// A fresh browsing request uses its own budget, not the minimum of all historic budgets.
// Allergy exclusions remain sticky. Follow-up quantity/order wording is handled separately.
export function shoppingLimits(message: string, history: string[] = []): Limits {
  const latest = extractLimits([message]);
  const all = extractLimits([...history, message]);
  return { ...latest, ...(all.allergens?.length ? { allergens: all.allergens } : {}) };
}

export function shoppingFilters<T extends Limits & { foodType?: FoodType; jainOnly?: boolean }>(
  args: T, limits: Limits, foodType?: FoodType, message = ""
): T {
  // Old messages and the model cannot silently reinstate stale limits.
  const result = { ...args };
  delete result.budget;
  delete result.minSpiceLevel;
  delete result.maxEtaMinutes;
  delete result.allergens;
  delete result.foodType;
  delete result.jainOnly;
  // If a user expresses an unusual budget/deadline phrasing, allow the validated
  // tool argument to interpret it. Never import a model's unrelated old budget.
  const inferred: Limits = {
    ...(/(?:₹|\brs\.?\s*\d|\binr\b|\bbudget\b|\brupees\b|\bprice\b)/i.test(message) && limits.budget === undefined && args.budget !== undefined ? {budget:args.budget} : {}),
    ...(/\b(?:minutes?|mins?|hours?)\b/i.test(message) && limits.maxEtaMinutes === undefined && args.maxEtaMinutes !== undefined ? {maxEtaMinutes:args.maxEtaMinutes} : {}),
  };
  const allergens = normalizeAllergens([...(args.allergens ?? []), ...(limits.allergens ?? [])]);
  return { ...result, ...inferred, ...limits, ...(allergens.length ? {allergens} : {}), ...(foodType ? {foodType} : {}), ...(/\bjain\b/i.test(message) ? {jainOnly:true} : {}) };
}

// Narrow fast path for generic browse prompts only. Specific foods, cuisines,
// requests to act and unsupported restrictions go through the normal Gemini path.
export function isBroadBrowse(message: string): boolean {
  const normalized = message.toLowerCase().replace(/[.!?]/g, " ").trim()
    .replace(/\b(?:under|below|within|budget(?: of)?|up to|at most|less than)\s*(?:₹|rs\s*|inr\s*)?\s*\d+\s*(?:rupees|rs|inr)?\b/g, " ")
    .replace(/\b(?:in|within|under)\s+\d+\s*(?:minutes?|mins?)\b/g, " ")
    .replace(/\b(?:non[ -]?veg(?:etarian)?|veg(?:etarian)?|egg(?:etarian)?|spicy)\b/g, " ")
    .replace(/\b(?:i|want|would|like|some|something|food|foods|meal|meals|items|options|please|show|me|find|recommend|suggest|get|a|the|and|in|minutes?|mins?)\b/g, " ")
    .replace(/\s+/g, " ").trim();
  return normalized === "" && /\b(?:food|foods|meal|meals|items|options|something|veg(?:etarian)?|non[ -]?veg(?:etarian)?|spicy)\b/i.test(message);
}
