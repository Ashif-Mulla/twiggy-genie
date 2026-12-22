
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

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);

    const parsed = evalSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid evaluation profile",
          details: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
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
      return NextResponse.json(
        { error: "Unsupported city" },
        { status: 400 }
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
      return NextResponse.json(
        {
          error: "Unsupported allergens",
          allergens: unsupportedAllergens,
        },
        { status: 400 }
      );
    }

    const deliveryAddress = address ?? {
      label: `${city} Default Evaluation Address`,
      ...CITY_COORDINATES[city],
    };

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

    return NextResponse.json(
      { token },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  } catch {
    return NextResponse.json(
      { error: "Evaluation token creation failed" },
      { status: 500 }
    );
  }
}
