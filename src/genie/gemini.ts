import { fetchWithRetry } from "./reliability";
import { declarations, SYSTEM } from "./policy";
export type Part = { text?: string; functionCall?: { name: string; args?: unknown; id?: string }; functionResponse?: { name: string; response: Record<string, unknown>; id?: string }; thought?: boolean; thoughtSignature?: string };
export type Content = { role: "user" | "model"; parts: Part[] };
export async function generate(contents: Content[], signal: AbortSignal): Promise<Content> {
  const key = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  if (!key || !/^[a-zA-Z0-9._-]+$/.test(model)) throw new Error("Gemini configuration missing or invalid");
  const response = await fetchWithRetry(() => fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: SYSTEM }] }, contents, tools: [{ functionDeclarations: declarations() }], generationConfig: { temperature: 0.1, maxOutputTokens: 2048 } }), signal,
  }), signal);
  if (!response.ok) throw new Error(`Gemini HTTP ${response.status}`);
  const result = await response.json() as { candidates?: { content?: Content }[] };
  const content = result.candidates?.[0]?.content;
  if (!content || !Array.isArray(content.parts)) throw new Error("Gemini returned no usable response");
  return { role: "model", parts: content.parts };
}
