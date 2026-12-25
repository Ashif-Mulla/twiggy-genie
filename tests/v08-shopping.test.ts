import { describe, it, expect } from "vitest";
import { cartActionSchema, manualConstraints } from "../src/commerce/cart";
import { isBroadBrowse, shoppingFilters, shoppingLimits } from "../src/genie/shopping";
import { getMenuInput, searchRestaurantsInput, addToCartInput } from "../src/mcp/schemas";
import { validateDish, type SafetyDish, type SafetyProfile } from "../src/commerce/safety";

describe("V0.8: shopping scope and exact dietary filters", () => {
  it("new budget replaces historic budget while allergies remain protected", () => {
    expect(shoppingLimits("I want food under 500", ["food under 300 without peanuts"]))
      .toEqual({budget:500,allergens:["peanut"]});
  });
  it("reads the budget even when a deadline appears first", () => {
    expect(shoppingLimits("within 30 minutes under 500")).toEqual({budget:500,maxEtaMinutes:30});
  });
  it("preserves conservative model allergen exclusions even when not parsed", () => {
    expect(shoppingFilters({allergens:["tree_nut"]}, {}, undefined, "no cashews")).toEqual({allergens:["tree_nut"]});
  });
  it("new browse has no stale spice, ETA or budget", () => {
    expect(shoppingLimits("show me vegetarian options", ["spicy under 300 in 30 minutes"])).toEqual({});
  });
  it("model cannot silently reapply obsolete constraints", () => {
    expect(shoppingFilters({budget:300, minSpiceLevel:2, maxEtaMinutes:20, foodType:"veg" as const, limit:3}, {budget:500}, "nonveg")).toEqual({budget:500, foodType:"nonveg", limit:3});
  });
  it.each(["I want food under 500", "show me vegetarian options", "show non veg items", "Something spicy under ₹300 in 30 minutes", "suggest food below 300"])("recognizes generic browse: %s", text=>expect(isBroadBrowse(text)).toBe(true));
  it.each(["find chicken biryani", "show Punjabi food", "order food under 500", "remove my food", "food without gluten", "vegan food"])("does not erase specific user intent: %s",text=>expect(isBroadBrowse(text)).toBe(false));
  it("manual edits release budget, ETA, spice and diet but keep allergy/address", () => {
    const addressId="f4632bf0-b5da-4d49-9a10-aca123450000";
    expect(manualConstraints({budget:300, minSpiceLevel:3,maxEtaMinutes:30,foodType:"veg",allergens:["peanut"],addressId})).toEqual({allergens:["peanut"],addressId});
  });
  it("manual storage flag cannot be supplied via strict public schemas", () => {
    expect(cartActionSchema.safeParse({action:"add",dishId:"D1",quantity:1,constraints:{shopping:true}}).success).toBe(false);
    expect(addToCartInput.safeParse({dishId:"D1",constraints:{shopping:true}}).success).toBe(false);
  });
  it("supports food type in both MCP catalogue tools", () => {
    expect(searchRestaurantsInput.parse({foodType:"veg"}).foodType).toBe("veg");
    expect(getMenuInput.parse({restaurantId:"R1",foodType:"nonveg"}).foodType).toBe("nonveg");
    expect(searchRestaurantsInput.safeParse({foodType:"all"}).success).toBe(false);
  });
  const profile: SafetyProfile={diet:"nonveg",city:"Bengaluru",allergens:["peanut"],budget:null};
  const dish: SafetyDish={id:"D1",name:"Dosa",veg_type:"veg",allergens:[],price:272,spice_level:1,jain_friendly:true};
  const restaurant={id:"R1",city:"Bengaluru",is_open:true};
  it("veg and nonveg are exact; egg is separate", () => {
    expect(validateDish(profile,dish,restaurant,{foodType:"veg"}).allowed).toBe(true);
    expect(validateDish(profile,{...dish,veg_type:"nonveg"},restaurant,{foodType:"veg"}).allowed).toBe(false);
    expect(validateDish(profile,{...dish,veg_type:"egg"},restaurant,{foodType:"nonveg"}).allowed).toBe(false);
    expect(validateDish(profile,{...dish,veg_type:"nonveg"},restaurant,{foodType:"nonveg"}).allowed).toBe(true);
  });
  it("Jain-only lookup rejects a non-Jain dish",()=>{
    expect(validateDish(profile,{...dish,jain_friendly:false},restaurant,{jainOnly:true}).allowed).toBe(false);
  });
  it("explicit allergy, city and restaurant checks continue in all-food shopping", () => {
    expect(validateDish(profile,{...dish,allergens:["peanut"]},restaurant).allowed).toBe(false);
    expect(validateDish(profile,dish,{...restaurant,is_open:false}).allowed).toBe(false);
    expect(validateDish(profile,dish,{...restaurant,city:"Delhi"}).allowed).toBe(false);
  });
});
