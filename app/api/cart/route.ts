import { readLimitedJson, RequestSecurityError } from "../../../src/security/request";

import { NextResponse } from "next/server";

import {
  requireUser,
  AuthError,
} from "../../../src/auth/session";

import {
  getCart,
  mutateCart,
  cartActionSchema,
  CartError,
} from "../../../src/commerce/cart";

function handleError(error: unknown) {
  if (error instanceof AuthError) {
    return NextResponse.json(
      { error: error.message },
      { status: 401 }
    );
  }

  if (error instanceof CartError) {
    return NextResponse.json(
      {
        success: false,
        error: error.message,
        violations: error.violations,
      },
      { status: error.status }
    );
  }

  return NextResponse.json(
    { error: "Cart operation failed" },
    { status: 500 }
  );
}

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);

    const cart = await getCart(user.id);

    return NextResponse.json(
      {
        success: true,
        cart,
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (error) {
    if (error instanceof RequestSecurityError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    return handleError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);

    const body = await readLimitedJson(request);

    const parsed = cartActionSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid cart operation",
          details:
            parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const cart = await mutateCart(
      user.id,
      parsed.data
    );

    return NextResponse.json(
      {
        success: true,
        message: "Cart updated",
        cart,
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (error) {
    if (error instanceof RequestSecurityError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    return handleError(error);
  }
}
