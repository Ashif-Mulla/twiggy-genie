
const ALLERGEN_ALIASES: Record<string, string> = {
    milk: "dairy",
    peanuts: "peanut",
    groundnut: "peanut",
    groundnuts: "peanut",
    tree_nuts: "tree_nut",
    treenuts: "tree_nut",
    treenut: "tree_nut",
    prawns: "shellfish",
    prawn: "shellfish",
    shrimp: "shellfish",
    shrimps: "shellfish",
    eggs: "egg",
    soybeans: "soy",
    soybean: "soy",
    soya: "soy",
  };

  export function normalizeAllergen(
    value: string
  ): string {
    const normalized = value
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, "_");

    return Object.prototype.hasOwnProperty.call(
      ALLERGEN_ALIASES,
      normalized
    )
      ? ALLERGEN_ALIASES[normalized]
      : normalized;
  }

  export function normalizeAllergens(
    allergens: string[]
  ): string[] {
    return [
      ...new Set(
        allergens.map(normalizeAllergen).filter(Boolean)
      ),
    ].sort();
  }

// Vocabulary verified against the supplied v1 catalogue.
export const KNOWN_ALLERGENS = ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"] as const;
export function unknownAllergens(values: string[]): string[] {
  const known = new Set<string>(KNOWN_ALLERGENS);
  return normalizeAllergens(values).filter(value => !known.has(value));
}
