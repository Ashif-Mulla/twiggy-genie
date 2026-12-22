import { CartError } from "../../../../src/commerce/cart";

import { NextResponse } from "next/server";

import {
  requireUser,
  AuthError,
} from "../../../../src/auth/session";

import {
  previewOrder,
  OrderError,
} from "../../../../src/commerce/orders";

import {
  ConfirmationError,
} from "../../../../src/commerce/confirmation";

export async function POST(
  request: Request
) {
  try {
    const user = await requireUser(request);

    const result = await previewOrder(
      user.id
    );

    return NextResponse.json(
      {
        success: true,
        ...result,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (error) {
    if (error instanceof CartError) return NextResponse.json({ success: false, error: error.message, violations: error.violations }, { status: error.status });
    if (error instanceof AuthError) {
      return NextResponse.json(
        {
          success: false,
          error: error.message,
        },
        { status: 401 }
      );
    }

    if (error instanceof OrderError) {
      return NextResponse.json(
        {
          success: false,
          error: error.message,
          code: error.code,
          violations: error.violations,
        },
        { status: error.status }
      );
    }

    if (error instanceof ConfirmationError) {
      return NextResponse.json(
        {
          success: false,
          error: error.message,
          code: error.code,
        },
        { status: error.status }
      );
    }

    return NextResponse.json(
      {
        success: false,
        error: "Order preview failed",
      },
      { status: 500 }
    );
  }
}
