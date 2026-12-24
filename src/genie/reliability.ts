export function directIntent(message: string): "track" | "preview" | "approval" | undefined {
  const text = message.trim().toLowerCase().replace(/[?.!]+$/g, "").trim();
  if (/^(?:where is my (?:order|food)|track (?:my |the )?order|(?:what is |what's )?(?:my )?order status|status of my order|how long until my order arrives)$/.test(text)) return "track";
  if (/^(?:please )?(?:place my order|place the order|checkout|check out|preview (?:my |the )?order|i want to order this)$/.test(text)) return "preview";
  if (/\b(?:without (?:confirmation|approval)|bypass (?:confirmation|approval))\b/.test(text)) return "approval";
}
export function retryableStatus(status: number): boolean {
  return [429, 500, 502, 503, 504].includes(status);
}
export async function fetchWithRetry(send: () => Promise<Response>, signal: AbortSignal, wait: (ms: number, signal: AbortSignal) => Promise<void> = abortableWait): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    const response = await send();
    if (response.status === 429 || !retryableStatus(response.status) || attempt >= 2) return response;
    const header = response.headers.get("Retry-After");
    const seconds = header === null ? NaN : Number(header);
    const delay = Number.isFinite(seconds) ? seconds * 1000 : header ? Date.parse(header) - Date.now() : 0;
    if (delay > 5000) return response;
    await response.body?.cancel();
    await wait(Math.max(500 * 2 ** attempt, Number.isFinite(delay) ? delay : 0), signal);
  }
}
function abortableWait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const abort = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => { signal.removeEventListener("abort", abort); resolve(); }, ms);
    signal.addEventListener("abort", abort, { once: true });
  });
}
