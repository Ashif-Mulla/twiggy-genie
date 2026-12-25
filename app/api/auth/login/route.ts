
import { NextResponse } from "next/server";
import { z } from "zod";

import { database } from "../../../../src/db/client";
import { verifyPassword } from "../../../../src/auth/password";
import { startFreshShoppingSession } from "../../../../src/auth/start-session";
import { createToken } from "../../../../src/auth/jwt";

import {
  enforceRateLimit,
  RateLimitError,
  rateLimitHeaders,
} from "../../../../src/security/rate-limit";

import {
  getClientIdentifier,
} from "../../../../src/security/client-ip";

import {
  readLimitedJson,
  RequestSecurityError,
  safeErrorLog,
} from "../../../../src/security/request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),

  password: z.string().min(1).refine(
    (password) =>
      Buffer.byteLength(password, "utf8") <= 72,
    "Password is too long"
  ),
}).strict();

function jsonResponse(
  data: unknown,
  status: number,
  headers: Record<string, string> = {}
) {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...headers,
    },
  });
}

export async function POST(request: Request) {
  try {
    // Distributed rate limiting.

    const rateLimit = await enforceRateLimit(
      "login",
      getClientIdentifier(request)
    );

    // Secure JSON parsing.

    const body = await readLimitedJson(request);

    const parsed = loginSchema.safeParse(body);

    if (!parsed.success) {
      return jsonResponse(
        {
          success: false,
          error: "Invalid login details",
        },
        400
      );
    }

    const { email, password } = parsed.data;

    const db = database();

    const user = await db.user.findUnique({
      where: { email },

      select: {
        id: true,
        email: true,
        passwordHash: true,
        tokenVersion: true,
        profile: true,
      },
    });

    if (!user || !user.passwordHash) {
      return jsonResponse(
        {
          success: false,
          error: "Invalid email or password",
        },
        401
      );
    }

    const validPassword = await verifyPassword(
      password,
      user.passwordHash
    );

    if (!validPassword) {
      return jsonResponse(
        {
          success: false,
          error: "Invalid email or password",
        },
        401
      );
    }

    // Start a new shopping session, not a continuation of the previous cart.
    // Revoking older tokens prevents a stale tab from using the previous login.
    const newVersion = await startFreshShoppingSession(user.id);
    const token = await createToken(user.id, newVersion);

    return jsonResponse(
      {
        success: true,
        message: "Login successful",
        token,

        user: {
          id: user.id,
          email: user.email,
          profile: user.profile,
        },
      },
      200,
      rateLimitHeaders(rateLimit)
    );

  } catch (error) {

    if (error instanceof RateLimitError) {
      return jsonResponse(
        {
          success: false,
          error: error.message,
          code: error.code,
        },
        429,
        rateLimitHeaders(error.result)
      );
    }

    if (error instanceof RequestSecurityError) {
      return jsonResponse(
        {
          success: false,
          error: error.message,
          code: error.code,
        },
        error.status
      );
    }

    safeErrorLog("AUTH_LOGIN_ERROR", error);

    return jsonResponse(
      {
        success: false,
        error: "Login failed",
      },
      500
    );
  }
}
