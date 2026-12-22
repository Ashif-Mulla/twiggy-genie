import { describe, expect, it } from "vitest";
import { normalizeAllergens, unknownAllergens } from "../src/commerce/allergens";
import { validateDish } from "../src/commerce/safety";
import { addToCartInput } from "../src/mcp/schemas";
import { readFileSync } from "node:fs";

describe("V0.3 hardening", () => {
  it("normalizes aliases", () => expect(normalizeAllergens(["Peanuts", "groundnuts", "Tree Nuts"])).toEqual(["peanut", "tree_nut"]));
  it("rejects unknown exclusions", () => expect(unknownAllergens(["peanuts", "unknown"])).toEqual(["unknown"]));
  it("fails closed on unknown exclusions", () => expect(validateDish({diet:"veg",city:"Pune",allergens:[],budget:null},{id:"D1",name:"Test",veg_type:"veg",jain_friendly:true,allergens:[],price:10,spice_level:2},{id:"R1",city:"Pune",is_open:true},{allergens:["unknown"]}).allowed).toBe(false));
  it("keeps legacy add requests", () => expect(addToCartInput.parse({dishId:"D2118"}).mode).toBe("add"));
  it("supports zero quantity set", () => expect(addToCartInput.parse({mode:"set",dishId:"D2118",quantity:0}).quantity).toBe(0));
  it("supports clear", () => expect(addToCartInput.parse({mode:"clear"}).mode).toBe("clear"));
  it("rejects unknown tool fields", () => expect(addToCartInput.safeParse({dishId:"D2118",userId:"other"}).success).toBe(false));
  it("does not select restaurant descriptions in search or menu", () => {
    for (const file of ["src/commerce/search.ts", "src/commerce/menu.ts"]) expect(readFileSync(file,"utf8")).not.toMatch(/description\s*:/);
  });
});
