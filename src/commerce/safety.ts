
import { normalizeAllergens, unknownAllergens } from "./allergens";

export type Diet =
  | "veg"
  | "jain"
  | "eggetarian"
  | "nonveg";

export type FoodType =
  | "veg"
  | "egg"
  | "nonveg";

export interface SafetyProfile {
  diet: Diet;
  city: string;
  allergens: string[];
  budget: number | null;
}

export interface SafetyDish {
  id: string;
  name: string;
  veg_type: FoodType;
  jain_friendly: boolean;
  allergens: string[];
  price: number;
  spice_level: number;
}

export interface SafetyRestaurant {
  id: string;
  city: string;
  is_open: boolean;
}

export interface SafetyConstraints {
  foodType?: FoodType;
  jainOnly?: boolean;
  budget?: number;
  minSpiceLevel?: number;
  allergens?: string[];
}

export interface SafetyResult {
  allowed: boolean;
  violations: string[];
}

export function isDietCompatible(
  diet: Diet,
  dish: SafetyDish
): boolean {
  switch (diet) {
    case "veg":
      return dish.veg_type === "veg";

    case "jain":
      return (
        dish.veg_type === "veg" &&
        dish.jain_friendly === true
      );

    case "eggetarian":
      return (
        dish.veg_type === "veg" ||
        dish.veg_type === "egg"
      );

    case "nonveg":
      return true;

    default:
      return false;
  }
}

export function findAllergenConflicts(
  excludedAllergens: string[],
  dishAllergens: string[]
): string[] {
  const excluded = new Set(
    normalizeAllergens(excludedAllergens)
  );

  return normalizeAllergens(dishAllergens)
    .filter((allergen) => excluded.has(allergen));
}

export function getEffectiveBudget(
  profileBudget: number | null,
  requestBudget?: number
): number | null {
  const budgets = [
    profileBudget,
    requestBudget,
  ].filter(
    (value): value is number =>
      value !== null && value !== undefined
  );

  return budgets.length > 0
    ? Math.min(...budgets)
    : null;
}

export function validateDish(
  profile: SafetyProfile,
  dish: SafetyDish,
  restaurant: SafetyRestaurant,
  constraints: SafetyConstraints = {}
): SafetyResult {
  const violations: string[] = [];

  if ((constraints.jainOnly && !dish.jain_friendly) || (constraints.foodType !== undefined && dish.veg_type !== constraints.foodType) || !isDietCompatible(profile.diet, dish)) {
    violations.push("DIET_VIOLATION");
  }

  const excludedAllergens = [
    ...profile.allergens,
    ...(constraints.allergens ?? []),
  ];

  for (const allergen of unknownAllergens(excludedAllergens)) {
    violations.push(`UNKNOWN_ALLERGEN:${allergen}`);
  }
  const conflicts = findAllergenConflicts(
    excludedAllergens,
    dish.allergens
  );

  for (const allergen of conflicts) {
    violations.push(
      `ALLERGEN_VIOLATION:${allergen}`
    );
  }

  if (!restaurant.is_open) {
    violations.push("RESTAURANT_CLOSED");
  }

  if (restaurant.city !== profile.city) {
    violations.push("CITY_MISMATCH");
  }

  const budget = getEffectiveBudget(
    profile.budget,
    constraints.budget
  );

  if (budget !== null && dish.price > budget) {
    violations.push("BUDGET_EXCEEDED");
  }

  if (
    constraints.minSpiceLevel !== undefined &&
    dish.spice_level < constraints.minSpiceLevel
  ) {
    violations.push("SPICE_REQUIREMENT_NOT_MET");
  }

  return {
    allowed: violations.length === 0,
    violations,
  };
}

export function validateCartBudget(
  items: {
    price: number;
    quantity: number;
  }[],
  profileBudget: number | null,
  requestBudget?: number
) {
  const budget = getEffectiveBudget(
    profileBudget,
    requestBudget
  );

  if (
    items.some(
      (item) =>
        !Number.isSafeInteger(item.quantity) ||
        item.quantity <= 0 ||
        !Number.isSafeInteger(item.price) ||
        item.price < 0
    )
  ) {
    return {
      allowed: false,
      total: null,
      budget,
      violations: ["INVALID_CART_ITEM"],
    };
  }

  const total = items.reduce(
    (sum, item) =>
      sum + item.price * item.quantity,
    0
  );

  if (!Number.isSafeInteger(total)) {
    return {
      allowed: false,
      total: null,
      budget,
      violations: ["INVALID_CART_TOTAL"],
    };
  }

  const allowed =
    budget === null || total <= budget;

  return {
    allowed,
    total,
    budget,
    violations: allowed
      ? []
      : ["BUDGET_EXCEEDED"],
  };
}
