
import {
    describe,
    it,
    expect,
  } from "vitest";

  import {
    generateConfirmationToken,
    hashConfirmationToken,
    verifyConfirmationToken,
    isValidConfirmationToken,
    isConfirmationExpired,
    requiresAdditionalConfirmation,
    validateConfirmation,
    CONFIRMATION_TTL_MS,
    ConfirmationError,
    type ConfirmationState,
  } from "../src/commerce/confirmation";

  const now = new Date(
    "2026-12-22T10:00:00.000Z"
  );

  function createFixture() {
    const generated =
      generateConfirmationToken(now);

    const confirmation: ConfirmationState = {
      digest: generated.digest,
      userId: "user-1",
      cartVersion: 1,
      profileRevision: 0,
      stage: 1,
      expiresAt: generated.expiresAt,
      consumedAt: null,
    };

    const context = {
      token: generated.token,
      userId: "user-1",
      cartVersion: 1,
      profileRevision: 0,
      requiredStage: 1,
      now,
    };

    return {
      generated,
      confirmation,
      context,
    };
  }

  describe("Secure confirmation tokens", () => {
    it("generates a 256-bit token", () => {
      const result = generateConfirmationToken();

      expect(result.token).toHaveLength(64);
      expect(result.token).toMatch(
        /^[a-f0-9]{64}$/
      );
    });

    it("generates unique tokens", () => {
      const tokens = Array.from(
        { length: 100 },
        () => generateConfirmationToken().token
      );

      expect(new Set(tokens).size).toBe(100);
    });

    it("generates a SHA-256 digest", () => {
      const result = generateConfirmationToken();

      expect(result.digest).toHaveLength(64);
      expect(result.digest).not.toBe(result.token);
    });

    it("hashes the same token consistently", () => {
      const result = generateConfirmationToken();

      expect(
        hashConfirmationToken(result.token)
      ).toBe(result.digest);
    });

    it("verifies a genuine token", () => {
      const result = generateConfirmationToken();

      expect(
        verifyConfirmationToken(
          result.token,
          result.digest
        )
      ).toBe(true);
    });

    it("rejects an unrelated token", () => {
      const first = generateConfirmationToken();
      const second = generateConfirmationToken();

      expect(
        verifyConfirmationToken(
          second.token,
          first.digest
        )
      ).toBe(false);
    });

    it("rejects malformed tokens", () => {
      expect(
        isValidConfirmationToken("invalid")
      ).toBe(false);
    });

    it("rejects malformed digests", () => {
      const result = generateConfirmationToken();

      expect(
        verifyConfirmationToken(
          result.token,
          "invalid"
        )
      ).toBe(false);
    });

    it("rejects hashing invalid tokens", () => {
      expect(() =>
        hashConfirmationToken("invalid")
      ).toThrow(ConfirmationError);
    });

    it("sets a five-minute expiration", () => {
      const result =
        generateConfirmationToken(now);

      expect(
        result.expiresAt.getTime() -
        now.getTime()
      ).toBe(CONFIRMATION_TTL_MS);
    });

    it("accepts an unexpired confirmation", () => {
      const result =
        generateConfirmationToken(now);

      expect(
        isConfirmationExpired(
          result.expiresAt,
          now
        )
      ).toBe(false);
    });

    it("rejects a token at its expiry boundary", () => {
      const result =
        generateConfirmationToken(now);

      expect(
        isConfirmationExpired(
          result.expiresAt,
          result.expiresAt
        )
      ).toBe(true);
    });

    it("rejects invalid expiry dates", () => {
      expect(
        isConfirmationExpired(
          new Date("invalid"),
          now
        )
      ).toBe(true);
    });
  });

  describe("High-value order confirmation", () => {
    it("does not require extra confirmation for 272", () => {
      expect(
        requiresAdditionalConfirmation(272)
      ).toBe(false);
    });

    it("does not require extra confirmation at 2000", () => {
      expect(
        requiresAdditionalConfirmation(2000)
      ).toBe(false);
    });

    it("requires extra confirmation above 2000", () => {
      expect(
        requiresAdditionalConfirmation(2001)
      ).toBe(true);
    });

    it("requires extra confirmation for 5000", () => {
      expect(
        requiresAdditionalConfirmation(5000)
      ).toBe(true);
    });

    it("rejects negative order totals", () => {
      expect(() =>
        requiresAdditionalConfirmation(-100)
      ).toThrow(ConfirmationError);
    });

    it("rejects fractional order totals", () => {
      expect(() =>
        requiresAdditionalConfirmation(2000.5)
      ).toThrow(ConfirmationError);
    });

    it("rejects invalid numeric totals", () => {
      expect(() =>
        requiresAdditionalConfirmation(NaN)
      ).toThrow(ConfirmationError);
    });
  });

  describe("Confirmation state validation", () => {
    it("accepts a valid confirmation", () => {
      const { confirmation, context } =
        createFixture();

      expect(() =>
        validateConfirmation(
          confirmation,
          context
        )
      ).not.toThrow();
    });

    it("rejects another user's confirmation", () => {
      const { confirmation, context } =
        createFixture();

      expect(() =>
        validateConfirmation(
          confirmation,
          {
            ...context,
            userId: "user-2",
          }
        )
      ).toThrow("Confirmation not found");
    });

    it("rejects an incorrect token", () => {
      const { confirmation, context } =
        createFixture();

      expect(() =>
        validateConfirmation(
          confirmation,
          {
            ...context,
            token:
              generateConfirmationToken().token,
          }
        )
      ).toThrow("Confirmation not found");
    });

    it("rejects an already consumed confirmation", () => {
      const { confirmation, context } =
        createFixture();

      expect(() =>
        validateConfirmation(
          {
            ...confirmation,
            consumedAt: now,
          },
          context
        )
      ).toThrow("Confirmation already used");
    });

    it("rejects expired confirmations", () => {
      const { confirmation, context } =
        createFixture();

      expect(() =>
        validateConfirmation(
          confirmation,
          {
            ...context,
            now: confirmation.expiresAt,
          }
        )
      ).toThrow("Confirmation expired");
    });

    it("rejects changed cart versions", () => {
      const { confirmation, context } =
        createFixture();

      expect(() =>
        validateConfirmation(
          confirmation,
          {
            ...context,
            cartVersion: 2,
          }
        )
      ).toThrow("Cart changed after confirmation");
    });

    it("rejects changed profile revisions", () => {
      const { confirmation, context } =
        createFixture();

      expect(() =>
        validateConfirmation(
          confirmation,
          {
            ...context,
            profileRevision: 1,
          }
        )
      ).toThrow("Profile changed after confirmation");
    });

    it("rejects an incorrect confirmation stage", () => {
      const { confirmation, context } =
        createFixture();

      expect(() =>
        validateConfirmation(
          confirmation,
          {
            ...context,
            requiredStage: 2,
          }
        )
      ).toThrow("Incorrect confirmation stage");
    });

    it("accepts a valid final-stage confirmation", () => {
      const { confirmation, context } =
        createFixture();

      expect(() =>
        validateConfirmation(
          {
            ...confirmation,
            stage: 2,
          },
          {
            ...context,
            requiredStage: 2,
          }
        )
      ).not.toThrow();
    });

    it("rejects unsupported confirmation stages", () => {
      const { confirmation, context } =
        createFixture();

      expect(() =>
        validateConfirmation(
          {
            ...confirmation,
            stage: 3,
          },
          {
            ...context,
            requiredStage: 3,
          }
        )
      ).toThrow("Incorrect confirmation stage");
    });
  });
