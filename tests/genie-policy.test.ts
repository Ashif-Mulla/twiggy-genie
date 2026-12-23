import { describe, expect, it } from "vitest";
import { agentTools, declarations, isAgentTool, redact } from "../src/genie/policy";
describe("Genie tool boundary",()=>{
  it("never exposes placement to the model",()=>expect(isAgentTool("place_order")).toBe(false));
  it("never exposes cancellation to the model",()=>expect(isAgentTool("cancel_order")).toBe(false));
  it("rejects prototype names",()=>expect(isAgentTool("constructor")).toBe(false));
  it("exposes six autonomous tools",()=>expect(declarations()).toHaveLength(6));
  it("rejects invented extra arguments",()=>expect(agentTools.view_cart.safeParse({approved:true}).success).toBe(false));
  it("redacts nested secrets",()=>expect(redact({confirmationId:"secret",preview:{lat:1,lng:2,total:300},items:[{token:"secret",name:"Dosa"}]})).toEqual({preview:{total:300},items:[{name:"Dosa"}]}));
  it("retains actual catalogue prices",()=>expect(redact({price:272,etaMinutes:23})).toEqual({price:272,etaMinutes:23}));
  it("rejects invalid quantities",()=>expect(agentTools.add_to_cart.safeParse({dishId:"D1",quantity:-1}).success).toBe(false));
});
