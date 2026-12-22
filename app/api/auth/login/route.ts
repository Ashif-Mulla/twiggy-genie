
import { NextResponse } from "next/server";
import { z } from "zod";
import { database } from "../../../../src/db/client";
import { verifyPassword } from "../../../../src/auth/password";
import { createToken } from "../../../../src/auth/jwt";

const loginSchema = z.object({
  email: z.string().trim().email().max(254)
    .transform((value) => value.toLowerCase()),

  password: z.string().min(1).refine(
    (value) => Buffer.byteLength(value, "utf8") <= 72,
    "Invalid password length"
  ),
});

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = loginSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid login data" },
        { status: 400 }
      );
    }

    const { email, password } = parsed.data;

    const user = await database().user.findUnique({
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
      return NextResponse.json(
        { error: "Invalid email or password" },
        { status: 401 }
      );
    }

    const validPassword = await verifyPassword(
      password,
      user.passwordHash
    );

    if (!validPassword) {
      return NextResponse.json(
        { error: "Invalid email or password" },
        { status: 401 }
      );
    }

    const token = await createToken(
      user.id,
      user.tokenVersion
    );

    return NextResponse.json(
      {
        success: true,
        message: "Login successful",
        user: {
          id: user.id,
          email: user.email,
          profile: user.profile,
        },
        token,
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      }
    );
  } catch {
    return NextResponse.json(
      { error: "Login failed" },
      { status: 500 }
    );
  }
}
