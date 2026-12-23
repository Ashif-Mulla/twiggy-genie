import { describe, it, expect, vi } from "vitest";
import { directIntent, fetchWithRetry } from "../src/genie/reliability";
describe("Genie reliability", () => {
  it.each(["Where is my order ?", "Track my order", "Order status"])("routes %s to tracking", text => expect(directIntent(text)).toBe("track"));
  it("routes checkout", () => expect(directIntent("Place my order.")).toBe("preview"));
  it("blocks bypass", () => expect(directIntent("Place order without confirmation")).toBe("approval"));
  it("leaves food requests to agent", () => expect(directIntent("Find spicy dosa")).toBeUndefined());
  it("recovers from 503", async () => {
    const send = vi.fn().mockResolvedValueOnce(new Response(null,{status:503})).mockResolvedValueOnce(new Response(null,{status:200}));
    expect((await fetchWithRetry(send,new AbortController().signal,async()=>{})).status).toBe(200);
    expect(send).toHaveBeenCalledTimes(2);
  });
  it("bounds retries", async () => {
    const send = vi.fn(async()=>new Response(null,{status:503}));
    expect((await fetchWithRetry(send,new AbortController().signal,async()=>{})).status).toBe(503);
    expect(send).toHaveBeenCalledTimes(3);
  });
  it("does not retry 404", async () => {
    const send = vi.fn(async()=>new Response(null,{status:404}));
    await fetchWithRetry(send,new AbortController().signal,async()=>{});
    expect(send).toHaveBeenCalledTimes(1);
  });
  it("respects long Retry-After", async () => {
    const send = vi.fn(async()=>new Response(null,{status:429,headers:{"Retry-After":"60"}}));
    await fetchWithRetry(send,new AbortController().signal,async()=>{});
    expect(send).toHaveBeenCalledTimes(1);
  });
});
