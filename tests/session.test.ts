
import { describe, it, expect, vi, beforeEach } from "vitest";
import { randomBytes } from "node:crypto";
import { createToken } from "../src/auth/jwt";
import { requireUser } from "../src/auth/session";
import { database } from "../src/db/client";

vi.mock("../src/db/client", () => ({
  database: vi.fn(),
}));

const findUnique = vi.fn();

beforeEach(() => {
  process.env.JWT_SECRET = randomBytes(32).toString("hex");

  findUnique.mockReset();

  vi.mocked(database).mockReturnValue({
    user: { findUnique },
  } as unknown as ReturnType<typeof database>);
});

async function authenticatedRequest(version = 0) {
  const token = await createToken("test-user", version);

  return new Request("http://localhost/api/profile", {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
}

describe("Authentication middleware", () => {
  it("rejects missing authorization", async () => {
    const request = new Request("http://localhost");

    await expect(requireUser(request))
      .rejects.toThrow("Authorization header missing");
  });

  it("rejects malformed authorization", async () => {
    const request = new Request("http://localhost", {
      headers: { Authorization: "Basic invalid" },
    });

    await expect(requireUser(request))
      .rejects.toThrow("Invalid authorization header");
  });

  it("rejects invalid JWT", async () => {
    const request = new Request("http://localhost", {
      headers: { Authorization: "Bearer invalid-token" },
    });

    await expect(requireUser(request))
      .rejects.toThrow("Invalid or expired token");
  });

  it("rejects nonexistent users", async () => {
    findUnique.mockResolvedValue(null);

    await expect(requireUser(await authenticatedRequest()))
      .rejects.toThrow("User not found");
  });

  it("rejects revoked tokens", async () => {
    findUnique.mockResolvedValue({
      id: "test-user",
      tokenVersion: 1,
    });

    await expect(requireUser(await authenticatedRequest()))
      .rejects.toThrow("Token revoked");
  });

  it("accepts valid authenticated users", async () => {
    findUnique.mockResolvedValue({
      id: "test-user",
      email: "test@example.com",
      tokenVersion: 0,
      profile: null,
    });

    const user = await requireUser(
      await authenticatedRequest()
    );

    expect(user.id).toBe("test-user");
    expect(user.email).toBe("test@example.com");
  });
});
