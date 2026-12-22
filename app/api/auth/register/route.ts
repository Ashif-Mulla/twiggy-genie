
import { NextResponse } from "next/server";
import { z } from "zod";

import { database } from "../../../../src/db/client";
import { hashPassword } from "../../../../src/auth/password";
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

const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email(),

  password: z.string().min(8).refine(
    (password) =>
      Buffer.byteLength(password, "utf8") <= 72,
    "Password is too long"
  ),

  diet: z.enum([
    "veg",
    "jain",
    "eggetarian",
    "nonveg",
  ]),

  city: z.string().trim().min(1).max(100),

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
      "register",
      getClientIdentifier(request)
    );

    // Secure JSON parsing.

    const body = await readLimitedJson(request);

    const parsed = registerSchema.safeParse(body);

    if (!parsed.success) {
      return jsonResponse(
        {
          success: false,
          error: "Invalid registration details",
          details: parsed.error.flatten().fieldErrors,
        },
        400
      );
    }

    const {
      email,
      password,
      diet,
      city,
    } = parsed.data;

    const db = database();

    // Validate service city.

    const supportedCity =
      await db.restaurant.findFirst({
        where: { city },
        select: { id: true },
      });

    if (!supportedCity) {
      return jsonResponse(
        {
          success: false,
          error: "Unsupported city",
        },
        400
      );
    }

    // Check duplicate email.

    const existingUser = await db.user.findUnique({
      where: { email },
      select: { id: true },
    });

    if (existingUser) {
      return jsonResponse(
        {
          success: false,
          error: "Email already registered",
        },
        409
      );
    }

    // Securely hash the password.

    const passwordHash = await hashPassword(
      password
    );

    // Create user, profile and cart atomically.

    const user = await db.user.create({
      data: {
        email,
        passwordHash,

        profile: {
          create: {
            diet,
            city,
            allergens: [],
          },
        },

        cart: {
          create: {},
        },
      },

      select: {
        id: true,
        email: true,
        tokenVersion: true,
        profile: true,
      },
    });

    const token = await createToken(
      user.id,
      user.tokenVersion
    );

    return jsonResponse(
      {
        success: true,
        message: "Registration successful",
        token,

        user: {
          id: user.id,
          email: user.email,
          profile: user.profile,
        },
      },
      201,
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

    // Handle concurrent duplicate registrations.

    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002"
    ) {
      return jsonResponse(
        {
          success: false,
          error: "Email already registered",
        },
        409
      );
    }

    safeErrorLog("AUTH_REGISTER_ERROR", error);

    return jsonResponse(
      {
        success: false,
        error: "Registration failed",
      },
      500
    );
  }
}
