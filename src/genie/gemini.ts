import { pacedGeminiFetch } from "./quota";
import { fetchWithRetry } from "./reliability";
import { declarations, SYSTEM } from "./policy";
export type Part = { text?: string; functionCall?: { name: string; args?: unknown; id?: string }; functionResponse?: { name: string; response: Record<string, unknown>; id?: string }; thought?: boolean; thoughtSignature?: string };
export type Content = { role: "user" | "model"; parts: Part[] };
export type TokenUsage = {input: number; output: number; thinking: number; total: number};
export function parseUsage(value: unknown): TokenUsage | null {
  if (!value || typeof value !== "object") return null;
  const u = value as Record<string, unknown>;
  const fields = [u.promptTokenCount, u.candidatesTokenCount, u.thoughtsTokenCount ?? 0, u.totalTokenCount];
  if (!fields.every(n => typeof n === "number" && Number.isSafeInteger(n) && n >= 0)) return null;
  const [input, output, thinking, total] = fields as number[];
  return {input, output, thinking, total};
}
export async function generate(contents: Content[], signal: AbortSignal, onUsage?: (usage: TokenUsage | null) => void): Promise<Content> {
  const key = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  if (!key || !/^[a-zA-Z0-9._-]+$/.test(model)) throw new Error("Gemini configuration missing or invalid");
  const response = await fetchWithRetry(() => pacedGeminiFetch(() => fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: SYSTEM }] }, contents, tools: [{ functionDeclarations: declarations() }], generationConfig: { temperature: 0.1, maxOutputTokens: 2048 } }), signal,
  }), signal), signal);
  if (!response.ok) throw new Error(`Gemini HTTP ${response.status}`);
  const result = await response.json() as { candidates?: { content?: Content }[]; usageMetadata?: unknown };
  onUsage?.(parseUsage(result.usageMetadata));
  const content = result.candidates?.[0]?.content;
  if (!content || !Array.isArray(content.parts)) throw new Error("Gemini returned no usable response");
  return { role: "model", parts: content.parts };
}
