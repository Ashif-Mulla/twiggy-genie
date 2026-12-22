import { test, expect } from "vitest";
import { load, validate } from "../scripts/catalogue";
const { restaurants, dishes } = load();
test("original references and closed count", () => {
  expect(dishes[0]).toMatchObject({
    id: "D0001",
    restaurant_id: "R001",
    price: 343,
  });
  expect(restaurants.filter((x) => !x.is_open)).toHaveLength(9);
});
test.each([
  { id: "D0002" },
  { restaurant_id: "R999" },
  { price: "343" },
  { price: -1 },
  { spice_level: 6 },
  { jain_friendly: true, veg_type: "egg" },
  { allergens: ["unknown"] },
])("rejects %o", (change) => {
  expect(() =>
    validate(restaurants, [{ ...dishes[0], ...change }, ...dishes.slice(1)]),
  ).toThrow();
});
test("rejects truncation", () =>
  expect(() => validate(restaurants, dishes.slice(1))).toThrow());
