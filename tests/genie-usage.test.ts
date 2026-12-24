import { expect, it } from "vitest";
import { parseUsage } from "../src/genie/gemini";
it("records reported model token categories without inventing counts",()=>{
  expect(parseUsage({promptTokenCount:10,candidatesTokenCount:3,thoughtsTokenCount:2,totalTokenCount:15})).toEqual({input:10,output:3,thinking:2,total:15});
});
it("marks missing or invalid usage as unmeasured",()=>{
  expect(parseUsage(undefined)).toBeNull();
  expect(parseUsage({promptTokenCount:10,totalTokenCount:-1})).toBeNull();
});
