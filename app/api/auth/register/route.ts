
import { NextResponse } from "next/server";
import { z } from "zod";
import { database } from "../../../../src/db/client";
import { hashPassword } from "../../../../src/auth/password";
import { createToken } from "../../../../src/auth/jwt";

const registerSchema = z.object({
  email: z.string().trim().email().max(254)
    .transform((value) => value.toLowerCase()),

  password: z.string().min(8).refine(
    (value) => Buffer.byteLength(value, "utf8") <= 72,
    "Password must not exceed 72 bytes"
  ),

  diet: z.enum([
    "veg",
    "jain",
    "eggetarian",
    "nonveg",
  ]),

  city: z.string().trim().min(1).max(100),
});

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = registerSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid registration data",
          details: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const { email, password, diet, city } = parsed.data;
    const db = database();

    const supportedCity = await db.restaurant.findFirst({
      where: { city },
      select: { id: true },
    });

    if (!supportedCity) {
      return NextResponse.json(
        { error: "Unsupported city" },
        { status: 400 }
      );
    }

    const existingUser = await db.user.findUnique({
      where: { email },
      select: { id: true },
    });

    if (existingUser) {
      return NextResponse.json(
        { error: "Email already registered" },
        { status: 409 }
      );
    }

    const passwordHash = await hashPassword(password);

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

    return NextResponse.json(
      {
        success: true,
        message: "Registration successful",
        user: {
          id: user.id,
          email: user.email,
          profile: user.profile,
        },
        token,
      },
      {
        status: 201,
        headers: { "Cache-Control": "no-store" },
      }
    );
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { error: "Email already registered" },
        { status: 409 }
      );
    }

    return NextResponse.json(
      { error: "Registration failed" },
      { status: 500 }
    );
  }
}
