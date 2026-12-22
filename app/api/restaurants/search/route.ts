import { readLimitedJson, RequestSecurityError } from "../../../../src/security/request";

import { NextResponse } from "next/server";
import { z } from "zod";

import { database } from "../../../../src/db/client";

import {
  requireUser,
  AuthError,
} from "../../../../src/auth/session";

import {
  searchRestaurants,
} from "../../../../src/commerce/search";

import {
  CITY_COORDINATES,
  isSupportedCity,
} from "../../../../src/commerce/cities";

const searchSchema = z.object({
  query: z.string().trim().min(1)
    .max(200).optional(),

  cuisine: z.string().trim().min(1)
    .max(100).optional(),

  restaurantName: z.string().trim().min(1)
    .max(200).optional(),

  dishName: z.string().trim().min(1)
    .max(200).optional(),

  budget: z.number().int().positive()
    .max(100000).optional(),

  minSpiceLevel: z.number().int()
    .min(0).max(5).optional(),

  maxEtaMinutes: z.number().int()
    .positive().max(1440).optional(),

  minRating: z.number()
    .min(0).max(5).optional(),

  allergens: z.array(
    z.string().trim().min(1).max(50)
  ).max(30).optional(),

  addressId: z.string().uuid().optional(),

  limit: z.number().int()
    .min(1).max(50).default(10),
}).strict();

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);

    if (!user.profile) {
      return NextResponse.json(
        { error: "Profile not found" },
        { status: 404 }
      );
    }

    const body = await readLimitedJson(request);

    const parsed = searchSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid search filters",
          details:
            parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const { addressId, ...filters } = parsed.data;

    const db = database();

    const address = addressId
      ? await db.address.findFirst({
          where: {
            id: addressId,
            userId: user.id,
          },
        })
      : await db.address.findFirst({
          where: {
            userId: user.id,
          },
          orderBy: {
            id: "asc",
          },
        });

    if (addressId && !address) {
      return NextResponse.json(
        { error: "Address not found" },
        { status: 404 }
      );
    }

    if (!isSupportedCity(user.profile.city)) {
      return NextResponse.json(
        { error: "Unsupported city" },
        { status: 400 }
      );
    }

    const destination = address
      ? {
          lat: address.lat,
          lng: address.lng,
        }
      : CITY_COORDINATES[user.profile.city];

    const result = await searchRestaurants(
      user.profile,
      destination,
      filters
    );

    return NextResponse.json(
      {
        success: true,
        ...result,

        message:
          result.totalRestaurants === 0
            ? "No restaurants match your constraints"
            : "Matching restaurants found",
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (error) {
    if (error instanceof RequestSecurityError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: 401 }
      );
    }

    return NextResponse.json(
      { error: "Restaurant search failed" },
      { status: 500 }
    );
  }
}
