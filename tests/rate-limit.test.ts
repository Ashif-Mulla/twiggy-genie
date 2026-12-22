
import {
    describe,
    expect,
    it,
  } from "vitest";

  import {
    RATE_LIMITS,
    RateLimitError,
    createRateLimitKey,
    validateRateLimitPolicy,
    calculateRateLimitResult,
    rateLimitHeaders,
  } from "../src/security/rate-limit";

  const policy = {
    limit: 5,
    windowSeconds: 60,
  };

  const now = new Date(
    "2026-01-01T10:00:00.000Z"
  );

  const resetAt = new Date(
    "2026-01-01T10:01:00.000Z"
  );

  describe("Rate limit policies", () => {
    it("defines the MCP rate limit", () => {
      expect(RATE_LIMITS.mcp.limit).toBe(120);
    });

    it("defines the evaluation rate limit", () => {
      expect(RATE_LIMITS.evaluation.limit).toBe(30);
    });

    it("defines the login rate limit", () => {
      expect(RATE_LIMITS.login.limit).toBe(10);
    });

    it("defines the registration rate limit", () => {
      expect(RATE_LIMITS.register.limit).toBe(5);
    });

    it("accepts a valid policy", () => {
      expect(() =>
        validateRateLimitPolicy(policy)
      ).not.toThrow();
    });

    it("rejects zero limits", () => {
      expect(() =>
        validateRateLimitPolicy({
          limit: 0,
          windowSeconds: 60,
        })
      ).toThrow();
    });

    it("rejects negative limits", () => {
      expect(() =>
        validateRateLimitPolicy({
          limit: -1,
          windowSeconds: 60,
        })
      ).toThrow();
    });

    it("rejects fractional limits", () => {
      expect(() =>
        validateRateLimitPolicy({
          limit: 1.5,
          windowSeconds: 60,
        })
      ).toThrow();
    });

    it("rejects zero duration", () => {
      expect(() =>
        validateRateLimitPolicy({
          limit: 5,
          windowSeconds: 0,
        })
      ).toThrow();
    });

    it("rejects excessive window duration", () => {
      expect(() =>
        validateRateLimitPolicy({
          limit: 5,
          windowSeconds: 90000,
        })
      ).toThrow();
    });
  });

  describe("Rate limit key security", () => {
    it("generates deterministic keys", () => {
      expect(
        createRateLimitKey("mcp", "user-1")
      ).toBe(
        createRateLimitKey("mcp", "user-1")
      );
    });

    it("isolates different users", () => {
      expect(
        createRateLimitKey("mcp", "user-1")
      ).not.toBe(
        createRateLimitKey("mcp", "user-2")
      );
    });

    it("isolates different endpoints", () => {
      expect(
        createRateLimitKey("login", "client-1")
      ).not.toBe(
        createRateLimitKey("register", "client-1")
      );
    });

    it("does not store raw identifiers", () => {
      const key = createRateLimitKey(
        "evaluation",
        "192.168.1.10"
      );

      expect(key).not.toContain("192.168.1.10");
    });

    it("rejects empty identifiers", () => {
      expect(() =>
        createRateLimitKey("mcp", "")
      ).toThrow();
    });

    it("rejects whitespace identifiers", () => {
      expect(() =>
        createRateLimitKey("mcp", "   ")
      ).toThrow();
    });

    it("normalizes surrounding whitespace", () => {
      expect(
        createRateLimitKey("mcp", " user-1 ")
      ).toBe(
        createRateLimitKey("mcp", "user-1")
      );
    });
  });

  describe("Rate limit decisions", () => {
    it("allows the first request", () => {
      const result = calculateRateLimitResult(
        1, policy, resetAt, now
      );

      expect(result.allowed).toBe(true);
      expect(result.remaining).toBe(4);
    });

    it("allows the exact request limit", () => {
      const result = calculateRateLimitResult(
        5, policy, resetAt, now
      );

      expect(result.allowed).toBe(true);
      expect(result.remaining).toBe(0);
    });

    it("rejects requests above the limit", () => {
      const result = calculateRateLimitResult(
        6, policy, resetAt, now
      );

      expect(result.allowed).toBe(false);
    });

    it("never returns negative remaining requests", () => {
      const result = calculateRateLimitResult(
        100, policy, resetAt, now
      );

      expect(result.remaining).toBe(0);
    });

    it("calculates retry duration", () => {
      const result = calculateRateLimitResult(
        6, policy, resetAt, now
      );

      expect(result.retryAfter).toBe(60);
    });

    it("returns zero retry duration for allowed requests", () => {
      const result = calculateRateLimitResult(
        1, policy, resetAt, now
      );

      expect(result.retryAfter).toBe(0);
    });

    it("rounds retry duration upward", () => {
      const later = new Date(
        "2026-01-01T10:00:59.500Z"
      );

      const result = calculateRateLimitResult(
        6, policy, resetAt, later
      );

      expect(result.retryAfter).toBe(1);
    });

    it("rejects invalid request counts", () => {
      expect(() =>
        calculateRateLimitResult(
          -1, policy, resetAt, now
        )
      ).toThrow();
    });
  });

  describe("Rate limit response headers", () => {
    it("returns the configured limit", () => {
      const result = calculateRateLimitResult(
        1, policy, resetAt, now
      );

      expect(
        rateLimitHeaders(result)["X-RateLimit-Limit"]
      ).toBe("5");
    });

    it("returns remaining requests", () => {
      const result = calculateRateLimitResult(
        1, policy, resetAt, now
      );

      expect(
        rateLimitHeaders(result)["X-RateLimit-Remaining"]
      ).toBe("4");
    });

    it("includes Retry-After for blocked requests", () => {
      const result = calculateRateLimitResult(
        6, policy, resetAt, now
      );

      expect(
        rateLimitHeaders(result)["Retry-After"]
      ).toBe("60");
    });

    it("omits Retry-After for allowed requests", () => {
      const result = calculateRateLimitResult(
        1, policy, resetAt, now
      );

      expect(
        rateLimitHeaders(result)["Retry-After"]
      ).toBeUndefined();
    });

    it("creates a structured HTTP 429 error", () => {
      const result = calculateRateLimitResult(
        6, policy, resetAt, now
      );

      const error = new RateLimitError(result);

      expect(error.status).toBe(429);

      expect(error.code).toBe(
        "RATE_LIMIT_EXCEEDED"
      );

      expect(error.result.retryAfter).toBe(60);
    });
  });
