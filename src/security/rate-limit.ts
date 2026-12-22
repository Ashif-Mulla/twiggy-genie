
import { createHash } from "node:crypto";

import { database } from "../db/client";

export const RATE_LIMITS = {
  mcp: {
    limit: 120,
    windowSeconds: 60,
  },

  evaluation: {
    limit: 30,
    windowSeconds: 60,
  },

  login: {
    limit: 10,
    windowSeconds: 60,
  },

  register: {
    limit: 5,
    windowSeconds: 60,
  },
} as const;

export type RateLimitScope =
  keyof typeof RATE_LIMITS;

export interface RateLimitPolicy {
  limit: number;
  windowSeconds: number;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfter: number;
  resetAt: Date;
}

export class RateLimitError extends Error {
  public readonly status = 429;

  public readonly code = "RATE_LIMIT_EXCEEDED";

  constructor(
    public readonly result: RateLimitResult
  ) {
    super("Too many requests. Please try again later.");

    this.name = "RateLimitError";
  }
}

export function validateRateLimitPolicy(
  policy: RateLimitPolicy
): void {
  if (
    !Number.isSafeInteger(policy.limit) ||
    policy.limit <= 0 ||
    policy.limit > 1000000
  ) {
    throw new Error("Invalid rate limit");
  }

  if (
    !Number.isSafeInteger(policy.windowSeconds) ||
    policy.windowSeconds <= 0 ||
    policy.windowSeconds > 86400
  ) {
    throw new Error("Invalid rate limit window");
  }
}

export function createRateLimitKey(
  scope: RateLimitScope,
  identifier: string
): string {
  const normalized = identifier.trim();

  if (!normalized || normalized.length > 512) {
    throw new Error("Invalid rate limit identifier");
  }

  const hash = createHash("sha256")
    .update(normalized, "utf8")
    .digest("hex");

  return `${scope}:${hash}`;
}

export function calculateRateLimitResult(
  count: number,
  policy: RateLimitPolicy,
  resetAt: Date,
  now = new Date()
): RateLimitResult {
  validateRateLimitPolicy(policy);

  if (!Number.isSafeInteger(count) || count < 0) {
    throw new Error("Invalid request count");
  }

  if (
    !Number.isFinite(resetAt.getTime()) ||
    !Number.isFinite(now.getTime())
  ) {
    throw new Error("Invalid rate limit timestamp");
  }

  const allowed = count <= policy.limit;

  const remaining = Math.max(
    0,
    policy.limit - count
  );

  const retryAfter = allowed
    ? 0
    : Math.max(
        1,
        Math.ceil(
          (resetAt.getTime() - now.getTime()) / 1000
        )
      );

  return {
    allowed,
    limit: policy.limit,
    remaining,
    retryAfter,
    resetAt,
  };
}

interface RateLimitRow {
  count: number;
  expiresAt: Date;
  databaseNow: Date;
}

export async function consumeRateLimit(
  scope: RateLimitScope,
  identifier: string,
  policy: RateLimitPolicy = RATE_LIMITS[scope]
): Promise<RateLimitResult> {
  validateRateLimitPolicy(policy);

  const key = createRateLimitKey(
    scope,
    identifier
  );

  const db = database();

  // Atomic INSERT or UPDATE.
  // PostgreSQL serializes concurrent updates
  // to the same rate-limit key.

  const rows = await db.$queryRaw<RateLimitRow[]>`
    INSERT INTO "RateLimit" (
      "key",
      "count",
      "windowStart",
      "expiresAt"
    )
    VALUES (
      ${key},
      1,
      CURRENT_TIMESTAMP,
      CURRENT_TIMESTAMP +
        (${policy.windowSeconds} * INTERVAL '1 second')
    )

    ON CONFLICT ("key")
    DO UPDATE SET

      "count" = CASE
        WHEN "RateLimit"."expiresAt" <= CURRENT_TIMESTAMP
          THEN 1
        ELSE LEAST(
          "RateLimit"."count",
          ${policy.limit + 1}
        ) + CASE
          WHEN "RateLimit"."count" < ${policy.limit + 1}
            THEN 1
          ELSE 0
        END
      END,

      "windowStart" = CASE
        WHEN "RateLimit"."expiresAt" <= CURRENT_TIMESTAMP
          THEN CURRENT_TIMESTAMP
        ELSE "RateLimit"."windowStart"
      END,

      "expiresAt" = CASE
        WHEN "RateLimit"."expiresAt" <= CURRENT_TIMESTAMP
          THEN CURRENT_TIMESTAMP +
            (${policy.windowSeconds} * INTERVAL '1 second')
        ELSE "RateLimit"."expiresAt"
      END

    RETURNING
      "count",
      "expiresAt",
      CURRENT_TIMESTAMP AS "databaseNow"
  `;

  const row = rows[0];

  if (!row) {
    throw new Error("Rate limit operation failed");
  }

  return calculateRateLimitResult(
    row.count,
    policy,
    row.expiresAt,
    row.databaseNow
  );
}

export async function enforceRateLimit(
  scope: RateLimitScope,
  identifier: string,
  policy: RateLimitPolicy = RATE_LIMITS[scope]
): Promise<RateLimitResult> {
  const result = await consumeRateLimit(
    scope,
    identifier,
    policy
  );

  if (!result.allowed) {
    throw new RateLimitError(result);
  }

  return result;
}

export function rateLimitHeaders(
  result: RateLimitResult
): Record<string, string> {
  const headers: Record<string, string> = {
    "X-RateLimit-Limit": String(result.limit),

    "X-RateLimit-Remaining": String(
      result.remaining
    ),

    "X-RateLimit-Reset": String(
      Math.ceil(result.resetAt.getTime() / 1000)
    ),
  };

  if (!result.allowed) {
    headers["Retry-After"] = String(
      result.retryAfter
    );
  }

  return headers;
}

export async function cleanupExpiredRateLimits(
  now = new Date()
): Promise<number> {
  const result = await database().rateLimit.deleteMany({
    where: {
      expiresAt: {
        lte: now,
      },
    },
  });

  return result.count;
}
