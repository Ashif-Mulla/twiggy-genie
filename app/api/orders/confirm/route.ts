import { CartError } from "../../../../src/commerce/cart";

import { NextResponse } from "next/server";

import { z } from "zod";

import {
  requireUser,
  AuthError,
} from "../../../../src/auth/session";

import {
  confirmHighValueOrder,
  OrderError,
} from "../../../../src/commerce/orders";

import {
  ConfirmationError,
} from "../../../../src/commerce/confirmation";

const confirmationSchema = z.object({
  confirmationId: z.string().regex(
    /^[a-f0-9]{64}$/
  ),

  approved: z.literal(true),
}).strict();

export async function POST(
  request: Request
) {
  try {
    const user = await requireUser(request);

    const body = await request
      .json()
      .catch(() => null);

    const parsed =
      confirmationSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error:
            "A valid confirmation ID and explicit approval are required",
          code: "INVALID_REQUEST",
        },
        {
          status: 400,
        }
      );
    }

    const result =
      await confirmHighValueOrder(
        user.id,
        parsed.data.confirmationId,
        parsed.data.approved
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
        error: "Order confirmation failed",
      },
      { status: 500 }
    );
  }
}
