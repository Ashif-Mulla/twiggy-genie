import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { z } from "zod";
export const cities = [
  "Bengaluru",
  "Chennai",
  "Delhi",
  "Hyderabad",
  "Mumbai",
  "Pune",
] as const;
const rating = z.number().min(0).max(5);
const name = z.string().min(1);
const rid = z.string().regex(/^R\d{3}$/);
const restaurant = z.strictObject({
  id: rid,
  name,
  city: z.enum(cities),
  cuisine: name,
  description: z.string(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  rating,
  open_hours: name,
  is_open: z.boolean(),
  price_band: z.int().min(1).max(4),
});
const dish = z
  .strictObject({
    id: z.string().regex(/^D\d{4}$/),
    restaurant_id: rid,
    name,
    veg_type: z.enum(["veg", "egg", "nonveg"]),
    jain_friendly: z.boolean(),
    spice_level: z.int().min(0).max(5),
    allergens: z.array(
      z.enum([
        "peanut",
        "tree_nut",
        "soy",
        "gluten",
        "shellfish",
        "egg",
        "dairy",
      ]),
    ),
    price: z.int().positive(),
    prep_minutes: z.int().positive(),
    rating,
  })
  .refine((d) => !d.jain_friendly || d.veg_type === "veg");
export function validate(r: unknown, d: unknown) {
  const restaurants = z.array(restaurant).length(120).parse(r);
  const dishes = z.array(dish).length(3000).parse(d);
  const counts = new Map(restaurants.map((x) => [x.id, 0]));
  if (counts.size !== 120 || new Set(dishes.map((x) => x.id)).size !== 3000)
    throw Error("Duplicate ID");
  for (const x of dishes) {
    const n = counts.get(x.restaurant_id);
    if (n === undefined) throw Error("Orphan dish");
    counts.set(x.restaurant_id, n + 1);
  }
  if (
    [...counts.values()].some((n) => n !== 25) ||
    cities.some((c) => restaurants.filter((x) => x.city === c).length !== 20)
  )
    throw Error("Unexpected distribution");
  return { restaurants, dishes };
}
export function load() {
  function read(file: string, hash: string) {
    const bytes = readFileSync("data/twiggy_genie_v1/" + file + ".json");
    if (createHash("sha256").update(bytes).digest("hex") !== hash)
      throw Error("Source changed: " + file);
    return JSON.parse(bytes.toString());
  }
  return validate(
    read(
      "restaurants",
      "4b5456c2fc5d90e8f641a93bf0ed376503597e3eab25f3b7b5b1142235eaed08",
    ),
    read(
      "dishes",
      "c83e1dea36bc499cc46e5b01205694a7c3315d16720ab6caea08b3ed15b15c23",
    ),
  );
}
