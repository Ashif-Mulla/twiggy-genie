
import "dotenv/config";

import assert from "node:assert/strict";

import { randomUUID } from "node:crypto";

import { database } from "../src/db/client";

import {
  consumeRateLimit,
  enforceRateLimit,
  createRateLimitKey,
  rateLimitHeaders,
  RateLimitError,
} from "../src/security/rate-limit";

const db = database();

const runId = randomUUID();

const identifiers = {
  sequential: `${runId}-sequential`,
  concurrent: `${runId}-concurrent`,
  userA: `${runId}-user-a`,
  userB: `${runId}-user-b`,
  expiry: `${runId}-expiry`,
  enforcement: `${runId}-enforcement`,
};

const policy = {
  limit: 5,
  windowSeconds: 60,
};

const cleanupKeys = Object.values(
  identifiers
).flatMap((identifier) => [
  createRateLimitKey("mcp", identifier),
  createRateLimitKey("evaluation", identifier),
]);

let passed = 0;
let failed = 0;

function check(
  name: string,
  condition: boolean
) {
  if (condition) {
    passed++;

    console.log(`[PASS] ${name}`);
  } else {
    failed++;

    console.error(`[FAIL] ${name}`);
  }
}

async function main() {
  console.log(
    "\nTWIGGY GENIE RATE LIMIT INTEGRATION TESTS"
  );

  console.log(
    "========================================"
  );

  // SECTION 1: Sequential requests

  console.log("\nSECTION 1: SEQUENTIAL REQUESTS");

  for (let i = 1; i <= 5; i++) {
    const result = await consumeRateLimit(
      "mcp",
      identifiers.sequential,
      policy
    );

    check(
      `Request ${i} allowed`,
      result.allowed
    );

    check(
      `Request ${i} remaining count correct`,
      result.remaining === 5 - i
    );
  }

  const blocked = await consumeRateLimit(
    "mcp",
    identifiers.sequential,
    policy
  );

  check(
    "Sixth request blocked",
    !blocked.allowed
  );

  check(
    "Blocked request has zero remaining",
    blocked.remaining === 0
  );

  check(
    "Retry duration is valid",
    blocked.retryAfter > 0 &&
      blocked.retryAfter <= 60
  );

  check(
    "Retry-After header available",
    Number(
      rateLimitHeaders(blocked)["Retry-After"]
    ) > 0
  );

  // SECTION 2: Concurrent requests

  console.log("\nSECTION 2: CONCURRENT REQUESTS");

  const concurrentResults = await Promise.all(
    Array.from(
      { length: 20 },
      () =>
        consumeRateLimit(
          "mcp",
          identifiers.concurrent,
          policy
        )
    )
  );

  const allowedCount = concurrentResults.filter(
    (result) => result.allowed
  ).length;

  const blockedCount = concurrentResults.filter(
    (result) => !result.allowed
  ).length;

  check(
    "All 20 concurrent requests completed",
    concurrentResults.length === 20
  );

  check(
    "Exactly five concurrent requests allowed",
    allowedCount === 5
  );

  check(
    "Exactly fifteen concurrent requests blocked",
    blockedCount === 15
  );

  check(
    "No negative remaining counts",
    concurrentResults.every(
      (result) => result.remaining >= 0
    )
  );

  const concurrentRecord =
    await db.rateLimit.findUnique({
      where: {
        key: createRateLimitKey(
          "mcp",
          identifiers.concurrent
        ),
      },
    });

  check(
    "Concurrent counter exists in PostgreSQL",
    concurrentRecord !== null
  );

  check(
    "Counter saturation prevents unlimited growth",
    concurrentRecord?.count === 6
  );

  // SECTION 3: User and endpoint isolation

  console.log("\nSECTION 3: ISOLATION");

  for (let i = 0; i < 6; i++) {
    await consumeRateLimit(
      "mcp",
      identifiers.userA,
      policy
    );
  }

  const userA = await consumeRateLimit(
    "mcp",
    identifiers.userA,
    policy
  );

  const userB = await consumeRateLimit(
    "mcp",
    identifiers.userB,
    policy
  );

  check(
    "User A is rate limited",
    !userA.allowed
  );

  check(
    "User B remains unaffected",
    userB.allowed
  );

  check(
    "User B has independent counter",
    userB.remaining === 4
  );

  const evaluation = await consumeRateLimit(
    "evaluation",
    identifiers.userA,
    policy
  );

  check(
    "Different endpoint has independent limit",
    evaluation.allowed &&
      evaluation.remaining === 4
  );

  // SECTION 4: Expired window reset

  console.log("\nSECTION 4: WINDOW RESET");

  for (let i = 0; i < 6; i++) {
    await consumeRateLimit(
      "mcp",
      identifiers.expiry,
      policy
    );
  }

  const expiryKey = createRateLimitKey(
    "mcp",
    identifiers.expiry
  );

  // Expire only this test's own counter.
  // No existing user records are modified.

  await db.rateLimit.update({
    where: {
      key: expiryKey,
    },

    data: {
      expiresAt: new Date(
        Date.now() - 120000
      ),
    },
  });

  const reset = await consumeRateLimit(
    "mcp",
    identifiers.expiry,
    policy
  );

  check(
    "Expired window permits new requests",
    reset.allowed
  );

  check(
    "Counter resets correctly",
    reset.remaining === 4
  );

  const resetRecord =
    await db.rateLimit.findUnique({
      where: {
        key: expiryKey,
      },
    });

  check(
    "Database counter reset to one",
    resetRecord?.count === 1
  );

  check(
    "New expiration timestamp created",
    reset.resetAt.getTime() > Date.now()
  );

  // SECTION 5: Enforcement

  console.log("\nSECTION 5: ENFORCEMENT");

  const strictPolicy = {
    limit: 1,
    windowSeconds: 60,
  };

  const first = await enforceRateLimit(
    "mcp",
    identifiers.enforcement,
    strictPolicy
  );

  check(
    "Enforcement allows first request",
    first.allowed
  );

  let capturedError: unknown;

  try {
    await enforceRateLimit(
      "mcp",
      identifiers.enforcement,
      strictPolicy
    );
  } catch (error) {
    capturedError = error;
  }

  check(
    "Enforcement throws RateLimitError",
    capturedError instanceof RateLimitError
  );

  check(
    "Rate limit error contains HTTP 429",
    capturedError instanceof RateLimitError &&
      capturedError.status === 429
  );

  check(
    "Rate limit error contains retry duration",
    capturedError instanceof RateLimitError &&
      capturedError.result.retryAfter > 0
  );

  // FINAL SUMMARY

  console.log(
    "\n========================================"
  );

  console.log(
    "RATE LIMIT INTEGRATION TEST SUMMARY"
  );

  console.log(
    "========================================"
  );

  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);
  console.log(`Total: ${passed + failed}`);

  assert.equal(
    failed,
    0,
    "Rate limit integration tests failed"
  );

  console.log(
    "ALL RATE LIMIT INTEGRATION TESTS PASSED"
  );
}

main()
  .catch((error: unknown) => {
    console.error(
      "Integration test failed:",
      error instanceof Error
        ? error.name
        : "UnknownError"
    );

    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      // Remove only counters created by this run.

      const cleanup =
        await db.rateLimit.deleteMany({
          where: {
            key: {
              in: cleanupKeys,
            },
          },
        });

      console.log(
        `Test counters cleaned up: ${cleanup.count}`
      );
    } catch {
      console.error(
        "Test counter cleanup failed"
      );

      process.exitCode = 1;
    } finally {
      await db.$disconnect();
    }
  });
