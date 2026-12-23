import {describe,it,expect} from "vitest";
import {extractLimits,mergeLimits,declaredAllergies,supportedAllergies} from "../src/genie/constraints";
describe("Genie explicit constraints",()=>{
 it("extracts common restrictions",()=>expect(extractLimits(["Something spicy under ₹300 in 30 minutes. No peanuts."])).toEqual({budget:300,maxEtaMinutes:30,minSpiceLevel:2,allergens:["peanut"]}));
 it("does not treat minutes as money",()=>expect(extractLimits(["within 30 minutes"])).toEqual({maxEtaMinutes:30}));
 it("keeps stricter limits",()=>expect(mergeLimits({budget:500,maxEtaMinutes:60,allergens:["egg"]},{budget:300,maxEtaMinutes:30,allergens:["peanut"]})).toEqual({budget:300,maxEtaMinutes:30,allergens:["egg","peanut"]}));
 it("recognizes explicit allergy",()=>expect(declaredAllergies("I am allergic tp peanuts.")).toEqual(["peanut"]));
 it("rejects unsupported allergies",()=>expect(supportedAllergies(["unknown"])).toBe(false));
});
