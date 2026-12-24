import { describe, expect, it } from "vitest";
import { cooldownMs, SLOT_MS } from "../src/genie/quota";
describe("distributed Gemini quota policy", () => {
  it("paces at six seconds", () => expect(SLOT_MS).toBe(6000));
  it("defaults to sixty seconds", () => expect(cooldownMs(null)).toBe(60000));
  it("honors longer retry seconds", () => expect(cooldownMs("120")).toBe(120000));
  it("honors HTTP date", () => expect(cooldownMs("Thu, 01 Jan 1970 00:02:00 GMT", 0)).toBe(120000));
  it("handles invalid header", () => expect(cooldownMs("invalid")).toBe(60000));
});
