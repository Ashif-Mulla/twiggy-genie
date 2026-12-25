import { handleMcpPost } from "../mcp/http";
import { z } from "zod";
const responseSchema = z.object({ result: z.object({ isError: z.boolean().optional(), structuredContent: z.unknown().optional(), content: z.array(z.object({ type: z.string(), text: z.string().optional() })).optional() }).optional(), error: z.unknown().optional() });
// In-process HTTP adapter: identical authenticated MCP route, no public URL or SSRF.
export async function callMcp(request: Request, name: string, args: unknown, shopping = false): Promise<{ok: boolean; data: unknown}> {
  const headers = new Headers({ authorization: request.headers.get("authorization") ?? "", "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-11-25" });
  const response = await handleMcpPost(new Request(new URL("/mcp", request.url), { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) }), shopping);
  if (!response.ok) return { ok: false, data: { error: `MCP request failed (${response.status})` } };
  const parsed = responseSchema.safeParse(await response.json());
  if (!parsed.success || !parsed.data.result) return { ok: false, data: { error: "Invalid MCP response" } };
  const result = parsed.data.result;
  let data = result.structuredContent;
  if (data === undefined) {
    try { data = JSON.parse(result.content?.[0]?.text ?? "{}"); } catch { data = { error: "Tool failed" }; }
  }
  return { ok: !result.isError, data };
}
