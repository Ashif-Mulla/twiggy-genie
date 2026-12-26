import { describe,it,expect,vi,afterEach } from "vitest";
import { periodAt } from "../src/discovery/recommend";
import { getWeather,interpretWeather } from "../src/discovery/weather";
import { normalizeHinglish,explicitHinglishEdit } from "../src/genie/hinglish";
import { isBroadBrowse } from "../src/genie/shopping";
import { extractLimits } from "../src/genie/constraints";
import { createInput, joinInput, editInput } from "../src/groups/service";
afterEach(()=>vi.restoreAllMocks());
describe("V0.9 context",()=>{
 it("uses user's timezone",()=>{expect(periodAt("Asia/Kolkata",new Date("2026-12-25T03:00:00Z"))).toBe("breakfast");expect(periodAt("UTC",new Date("2026-12-25T03:00:00Z"))).toBe("late night")});
 it("classifies rain before heat",()=>expect(interpretWeather(33,61).condition).toBe("rainy"));
 it("doesn't contact weather without consent",async()=>{const f=vi.spyOn(globalThis,"fetch");expect(await getWeather({lat:12,lng:77},false)).toBeNull();expect(f).not.toHaveBeenCalled()});
 it("weather outage falls back",async()=>{vi.spyOn(globalThis,"fetch").mockRejectedValueOnce(Error("offline"));expect(await getWeather({lat:14,lng:77},true)).toBeNull()});
 it("normalizes romanized budget",()=>{const s=normalizeHinglish("Bhai, ₹300 mein kuch spicy suggest karo");expect(extractLimits([s]).budget).toBe(300);expect(isBroadBrowse(s)).toBe(true)});
 it("normalizes Hindi numerals",()=>expect(extractLimits([normalizeHinglish("३०० में कुछ तीखा दिखाओ")]).budget).toBe(300));
 it("recognizes explicit cart commands only",()=>{expect(explicitHinglishEdit("Coffee hata do aur Coke daal do")).toBe(true);expect(explicitHinglishEdit("Coffee mat hata do")).toBe(false)});
 it("validates group invitation and limits",()=>{expect(joinInput.safeParse({invite:"guess",displayName:"A"}).success).toBe(false);expect(createInput.safeParse({restaurantId:"R085",displayName:"A",minutes:0}).success).toBe(false);expect(editInput.safeParse({roomId:"9d7fdadf-5d9e-4527-8729-f7283ada5baa",action:"set",dishId:"D1",quantity:101,ownRevision:0}).success).toBe(false)});
});
