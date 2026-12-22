
import { NextResponse } from "next/server";
import { z } from "zod";
import { database } from "../../../src/db/client";
import {
  requireUser,
  AuthError,
} from "../../../src/auth/session";

import { normalizeAllergens } from "../../../src/commerce/allergens";
import { readLimitedJson, RequestSecurityError } from "../../../src/security/request";

const profileSchema = z.object({
  diet: z.enum([
    "veg",
    "jain",
    "eggetarian",
    "nonveg",
  ]).optional(),

  city: z.string().trim().min(1).max(100).optional(),

  allergens: z.array(
    z.string().trim().min(1).max(50)
      .transform((value) => value.toLowerCase())
  ).max(30).optional(),

  budget: z.number().int().positive()
    .max(100000).nullable().optional(),
}).strict().refine(
  (value) => Object.keys(value).length > 0,
  "At least one profile field is required"
);

function handleError(error: unknown) {
  if (error instanceof RequestSecurityError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
  if (error instanceof AuthError) {
    return NextResponse.json(
      { error: error.message },
      { status: 401 }
    );
  }

  return NextResponse.json(
    { error: "Profile operation failed" },
    { status: 500 }
  );
}

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);

    const addresses = await database().address.findMany({
      where: { userId: user.id },
      orderBy: { id: "asc" },
    });

    return NextResponse.json(
      {
        success: true,
        profile: user.profile,
        addresses,
      },
      {
        headers: { "Cache-Control": "no-store" },
      }
    );
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireUser(request);
    const db = database();

    const body = await readLimitedJson(request);
    const parsed = profileSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid profile data" },
        { status: 400 }
      );
    }

    if (!user.profile) {
      return NextResponse.json(
        { error: "Profile not found" },
        { status: 404 }
      );
    }

    const data = parsed.data;

    if (data.city) {
      const restaurant = await db.restaurant.findFirst({
        where: { city: data.city },
        select: { id: true },
      });

      if (!restaurant) {
        return NextResponse.json(
          { error: "Unsupported city" },
          { status: 400 }
        );
      }
    }

    if (data.allergens !== undefined) {
      const dishes = await db.dish.findMany({
        select: { allergens: true },
      });

      const knownAllergens = new Set(
        normalizeAllergens(dishes.flatMap((dish) => dish.allergens))
      );

      data.allergens = normalizeAllergens(data.allergens);
      const unknown = data.allergens.filter(
        (allergen) => !knownAllergens.has(allergen)
      );

      if (unknown.length > 0) {
        return NextResponse.json(
          {
            error: "Unsupported allergens",
            allergens: unknown,
          },
          { status: 400 }
        );
      }

      data.allergens = [...new Set(data.allergens)];
    }

    const profile = await db.userProfile.update({
      where: { userId: user.id },
      data: {
        ...data,
        revision: { increment: 1 },
      },
    });

    return NextResponse.json(
      {
        success: true,
        message: "Profile updated",
        profile,
      },
      {
        headers: { "Cache-Control": "no-store" },
      }
    );
  } catch (error) {
    return handleError(error);
  }
}
