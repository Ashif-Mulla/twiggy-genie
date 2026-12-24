import { describe, expect, it } from "vitest";
import { cartActionSchema } from "../src/commerce/cart";
const addressId = "123e4567-e89b-42d3-a456-426614174000";
describe("cart address selection input", () => {
  it("accepts a UUID address", () => expect(cartActionSchema.safeParse({action:"select_address",addressId}).success).toBe(true));
  it("rejects a malformed address", () => expect(cartActionSchema.safeParse({action:"select_address",addressId:"other"}).success).toBe(false));
  it("rejects injected fields", () => expect(cartActionSchema.safeParse({action:"select_address",addressId,userId:"other"}).success).toBe(false));
});
