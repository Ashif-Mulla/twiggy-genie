import { createHash } from "node:crypto";
import { database } from "../db/client";

// Shared across serverless instances using the same database and quota scope.
export const SLOT_MS = 6000;
export function cooldownMs(header: string | null, now = Date.now()): number {
  const seconds = header === null ? NaN : Number(header);
  const delay = Number.isFinite(seconds) ? seconds * 1000 : header ? Date.parse(header) - now : 0;
  return Math.max(60000, Number.isFinite(delay) ? delay : 0);
}
function quotaKey(): string {
  const scope = process.env.GEMINI_QUOTA_SCOPE || process.env.GEMINI_API_KEY;
  if (!scope) throw new Error("Gemini quota scope missing");
  return "gemini-slot:" + createHash("sha256").update(scope).digest("hex");
}
export async function tryAcquireSlot(key: string): Promise<boolean> {
  const rows = await database().$queryRaw<{key: string}[]>`
    INSERT INTO "RateLimit" ("key", "count", "windowStart", "expiresAt")
    VALUES (${key}, 1, clock_timestamp(), clock_timestamp() + (${SLOT_MS} * interval '1 millisecond'))
    ON CONFLICT ("key") DO UPDATE SET
      "windowStart" = clock_timestamp(),
      "expiresAt" = clock_timestamp() + (${SLOT_MS} * interval '1 millisecond')
    WHERE "RateLimit"."expiresAt" <= clock_timestamp()
    RETURNING "key"
  `;
  return rows.length === 1;
}
export async function extendCooldown(key: string, ms: number): Promise<void> {
  await database().$executeRaw`
    INSERT INTO "RateLimit" ("key", "count", "windowStart", "expiresAt")
    VALUES (${key}, 1, clock_timestamp(), clock_timestamp() + (${ms} * interval '1 millisecond'))
    ON CONFLICT ("key") DO UPDATE SET
      "expiresAt" = GREATEST("RateLimit"."expiresAt", clock_timestamp() + (${ms} * interval '1 millisecond'))
  `;
}
function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const abort = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => { signal.removeEventListener("abort", abort); resolve(); }, ms);
    signal.addEventListener("abort", abort, {once: true});
  });
}
export async function pacedGeminiFetch(send: () => Promise<Response>, signal: AbortSignal): Promise<Response> {
  const key = quotaKey();
  // Do not reserve future slots: aborted requests cannot leave a queue of unused reservations.
  while (true) {
    signal.throwIfAborted();
    if (await tryAcquireSlot(key)) break;
    await wait(1000, signal);
  }
  signal.throwIfAborted();
  const response = await send();
  if (response.status === 429) await extendCooldown(key, cooldownMs(response.headers.get("Retry-After")));
  return response;
}
