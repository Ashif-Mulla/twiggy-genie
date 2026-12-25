import { describe, expect, it } from "vitest";
import { explicitFoodType, isShoppingMutationRequested, recommendationsForReply } from "../src/genie/recommendations";

const dish = (id: string, name: string, price: number, veg_type: "veg" | "egg" | "nonveg" = "veg") =>
  ({id, name, price, veg_type, delivery: {etaMinutes: 23}});
const restaurant = (id: string, name: string, dishes: ReturnType<typeof dish>[]) =>
  ({id, name, dishes, is_open: true});
const r1 = restaurant("R1","Sweet Corner 85", [
  dish("D1","Masala Dosa (Large)",272), dish("D2","Mysore Masala Dosa (Regular)",272),
  dish("D3","Gulab Jamun",124), dish("D4","Egg Biryani",280,"egg"),
]);
const r2 = restaurant("R2","Biryani Express 31", [
  dish("D5","Masala Dosa (Large)",300), dish("D6","Chicken Biryani",298,"nonveg"),
]);
const batch = {success:true, restaurants:[r1,r2]};
const ids = (result: ReturnType<typeof recommendationsForReply>) =>
  result.flatMap(group => group.dishes.map(d => d.id));

describe("V0.8 grounded food recommendations", () => {
  it("selects only dishes actually mentioned in the final response", () => {
    const reply = "1. **Sweet Corner 85** (South Indian)\n- Mysore Masala Dosa (Regular) — ₹272\n2. Biryani Express 31\n- Chicken Biryani — ₹298";
    expect(ids(recommendationsForReply(reply,[batch]))).toEqual(["D2","D6"]);
  });
  it("does not accidentally select a shorter overlapping dish name", () =>
    expect(ids(recommendationsForReply("Mysore Masala Dosa – ₹272",[batch]))).toEqual(["D2"]));
  it("preserves the catalogue's exact id, name, price, diet and eta", () =>
    expect(recommendationsForReply("Egg Biryani - ₹280",[batch])[0].dishes[0]).toEqual(r1.dishes[3]));
  it("disambiguates identical dish names using the restaurant", () =>
    expect(ids(recommendationsForReply("Biryani Express 31:\nMasala Dosa (Large)",[batch]))).toEqual(["D5"]));
  it("disambiguates identical dish names using price", () =>
    expect(ids(recommendationsForReply("Masala Dosa (Large) - ₹300",[batch]))).toEqual(["D5"]));
  it("does not guess between ambiguous ids", () =>
    expect(ids(recommendationsForReply("Masala Dosa (Large)",[batch],{fallback:true}))).toEqual([]));
  it("rejects swapped prices on the same line", () =>
    expect(ids(recommendationsForReply("Masala Dosa (Large) ₹298 and Chicken Biryani ₹272",[batch]))).toEqual([]));
  it("checks each correct price on the same line", () =>
    expect(ids(recommendationsForReply("Masala Dosa (Large) ₹300 and Chicken Biryani ₹298",[batch]))).toEqual(["D5","D6"]));
  it("does not attach a contradictory price", () =>
    expect(ids(recommendationsForReply("Sweet Corner 85: Masala Dosa (Large) - ₹1",[batch],{fallback:true}))).toEqual([]));
  it("does not render fabricated or unrelated food", () =>
    expect(ids(recommendationsForReply("Butter Chicken - ₹90",[batch]))).toEqual([]));
  it("accepts a trusted menu result", () =>
    expect(ids(recommendationsForReply("Gulab Jamun - ₹124",[{success:true,restaurant:r1,dishes:r1.dishes}]))).toEqual(["D3"]));
  it("ignores failures, malformed dishes and closed restaurants", () =>
    expect(ids(recommendationsForReply("Gulab Jamun and Chicken Biryani",[
      {success:false, restaurants:[r1]},
      {success:true, restaurants:[{...r1,is_open:false},{...r2,dishes:[{...r2.dishes[1],price:"298"}]}]},
    ]))).toEqual([]));
  it("never displays earlier results after a final empty search", () =>
    expect(ids(recommendationsForReply("Here are some options",[batch,{success:true,restaurants:[]}],{fallback:true}))).toEqual([]));
  it("never displays fallback recommendations after a no-match or service failure", () => {
    expect(ids(recommendationsForReply("No suitable dishes match your budget",[batch],{fallback:true}))).toEqual([]);
    expect(ids(recommendationsForReply("The request could not finish",[batch],{fallback:true}))).toEqual([]);
  });
  it("optionally gives a bounded recent grounded selection for a generic browse reply", () =>
    expect(ids(recommendationsForReply("Here are some options",[batch],{fallback:true}))).toEqual(["D1","D2","D3","D5","D6"]));
  it("does not surface recommendations for tracking or cart messages", () =>
    expect(ids(recommendationsForReply("Your order was placed earlier.",[batch],{fallback:true}))).toEqual([]));
});

describe("V0.8 explicit dietary intent and cart mutation guard", () => {
  it.each(["show me non veg dishes","I want non-vegetarian food","nonveg options"])("recognizes %s as nonveg", text =>
    expect(explicitFoodType(text)).toBe("nonveg"));
  it.each(["only vegetarian dishes","veg food","no non-veg please"])("recognizes %s as veg", text =>
    expect(explicitFoodType(text)).toBe("veg"));
  it.each(["egg dishes","eggetarian food","egg fried rice"])("recognizes %s as egg", text =>
    expect(explicitFoodType(text)).toBe("egg"));
  it.each(["both veg and nonveg dishes","food under 500","without eggs","I have an egg allergy","egg-free options"])("does not assign one type for %s", text =>
    expect(explicitFoodType(text)).toBeUndefined());
  it.each(["show veg dishes","I want food under 500","find non-veg dishes","recommend dosa","show order status","how can I add a dish?","do not add to the cart","show me what I can add to my cart","recommend food to add to the cart","update my budget to 500"])("does not edit on %s", text =>
    expect(isShoppingMutationRequested(text)).toBe(false));
  it.each(["add that dosa to my cart","remove the dosa","make it 2","clear my cart","please order chicken biryani","I would like to order dosa","can you add one more?"])("allows explicit action %s", text =>
    expect(isShoppingMutationRequested(text)).toBe(true));
});
