import {
    enforceRateLimit,
    RateLimitError,
    rateLimitHeaders,
  } from "../../../../src/security/rate-limit";

  import {
    getClientIdentifier,
  } from "../../../../src/security/client-ip";
import { NextResponse } from "next/server";
import { z } from "zod";

import { database } from "../../../../src/db/client";
import { createToken } from "../../../../src/auth/jwt";

import {
  CITY_COORDINATES,
  isSupportedCity,
} from "../../../../src/commerce/cities";

import {
  normalizeAllergens,
} from "../../../../src/commerce/allergens";

import {
  readLimitedJson,
  MAX_API_BODY_BYTES,
  RequestSecurityError,
  safeErrorLog,
} from "../../../../src/security/request";

export const runtime = "nodejs";

export const dynamic = "force-dynamic";

const evalSchema = z.object({
  diet: z.enum([
    "veg",
    "jain",
    "eggetarian",
    "nonveg",
  ]),

  allergens: z.array(
    z.string().trim().min(1).max(50)
  ).max(30).default([]),

  city: z.string().trim().min(1).max(100),

  budget: z.number().int().positive()
    .max(100000).nullable().optional(),

  address: z.object({
    label: z.string().trim().min(1).max(100)
      .default("Evaluation Address"),

    lat: z.number().finite().min(-90).max(90),

    lng: z.number().finite().min(-180).max(180),
  }).strict().optional(),
}).strict();

function jsonResponse(
  data: unknown,
  status: number
) {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function POST(request: Request) {
  try {
    await enforceRateLimit(
        "evaluation",
        getClientIdentifier(request)
      );
    // Reject oversized or malformed requests.

    const body = await readLimitedJson(
      request,
      MAX_API_BODY_BYTES
    );

    const parsed = evalSchema.safeParse(body);

    if (!parsed.success) {
      return jsonResponse(
        {
          error: "Invalid evaluation profile",
          details: parsed.error.flatten().fieldErrors,
        },
        400
      );
    }

    const {
      diet,
      allergens,
      city,
      budget,
      address,
    } = parsed.data;

    if (!isSupportedCity(city)) {
      return jsonResponse(
        { error: "Unsupported city" },
        400
      );
    }

    const db = database();

    const normalizedAllergens =
      normalizeAllergens(allergens);

    const dishes = await db.dish.findMany({
      select: { allergens: true },
    });

    const knownAllergens = new Set(
      normalizeAllergens(
        dishes.flatMap((dish) => dish.allergens)
      )
    );

    const unsupportedAllergens =
      normalizedAllergens.filter(
        (allergen) => !knownAllergens.has(allergen)
      );

    if (unsupportedAllergens.length > 0) {
      return jsonResponse(
        {
          error: "Unsupported allergens",
          allergens: unsupportedAllergens,
        },
        400
      );
    }

    const deliveryAddress = address ?? {
      label: `${city} Default Evaluation Address`,
      ...CITY_COORDINATES[city],
    };

    // Create an independent evaluation account.

    const user = await db.user.create({
      data: {
        profile: {
          create: {
            diet,
            city,
            allergens: normalizedAllergens,
            budget: budget ?? null,
          },
        },

        cart: {
          create: {},
        },

        addresses: {
          create: deliveryAddress,
        },
      },

      select: {
        id: true,
        tokenVersion: true,
      },
    });

    const token = await createToken(
      user.id,
      user.tokenVersion
    );

    // Preserve the evaluation API response contract.

    return jsonResponse({ token }, 200);

  } catch (error) {
    if (error instanceof RateLimitError) {
        return NextResponse.json(
          {
            error: error.message,
            code: error.code,
          },
          {
            status: 429,
            headers: {
              ...rateLimitHeaders(error.result),
              "Cache-Control": "no-store",
            },
          }
        );
      }
    if (error instanceof RequestSecurityError) {
      return jsonResponse(
        {
          error: error.message,
          code: error.code,
        },
        error.status
      );
    }

    safeErrorLog("EVAL_TOKEN_ERROR", error);

    return jsonResponse(
      { error: "Evaluation token creation failed" },
      500
    );
  }
}
