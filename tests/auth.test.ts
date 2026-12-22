
import { describe, it, expect, beforeAll } from "vitest";
import { randomBytes } from "node:crypto";

import {
  hashPassword,
  verifyPassword,
} from "../src/auth/password";

import {
  createToken,
  verifyToken,
} from "../src/auth/jwt";

beforeAll(() => {
  process.env.JWT_SECRET = randomBytes(32).toString("hex");
});

describe("Password security", () => {
  it("hashes passwords securely", async () => {
    const password = "TestPassword123";
    const hash = await hashPassword(password);

    expect(hash).not.toBe(password);
    expect(await verifyPassword(password, hash)).toBe(true);
  });

  it("rejects incorrect passwords", async () => {
    const hash = await hashPassword("TestPassword123");

    expect(
      await verifyPassword("WrongPassword", hash)
    ).toBe(false);
  });

  it("rejects short passwords", async () => {
    await expect(hashPassword("abc")).rejects.toThrow();
  });

  it("rejects passwords exceeding bcrypt byte limit", async () => {
    await expect(
      hashPassword("a".repeat(73))
    ).rejects.toThrow();
  });
});

describe("JWT authentication", () => {
  it("creates and verifies a valid token", async () => {
    const token = await createToken("test-user", 0);
    const result = await verifyToken(token);

    expect(result.userId).toBe("test-user");
    expect(result.tokenVersion).toBe(0);
  });

  it("rejects invalid tokens", async () => {
    await expect(
      verifyToken("invalid-token")
    ).rejects.toThrow();
  });

  it("rejects tampered tokens", async () => {
    const token = await createToken("test-user", 0);
    const parts = token.split(".");

    parts[1] = Buffer.from(
      JSON.stringify({ sub: "another-user" })
    ).toString("base64url");

    await expect(
      verifyToken(parts.join("."))
    ).rejects.toThrow();
  });
});
