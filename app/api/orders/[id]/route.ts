
import { NextResponse } from "next/server";

import { z } from "zod";

import {
  requireUser,
  AuthError,
} from "../../../../src/auth/session";

import {
  trackOrder,
  OrderError,
} from "../../../../src/commerce/orders";

export const dynamic = "force-dynamic";

const orderIdSchema = z.string().uuid();

export async function GET(
  request: Request,
  context: {
    params: Promise<{ id: string }>;
  }
) {
  try {
    const user = await requireUser(request);

    const { id } = await context.params;

    const parsed =
      orderIdSchema.safeParse(id);

    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: "Invalid order ID",
          code: "INVALID_ORDER_ID",
        },
        {
          status: 400,
        }
      );
    }

    const order = await trackOrder(
      user.id,
      parsed.data
    );

    return NextResponse.json(
      {
        success: true,
        order,
      },
      {
        status: 200,

        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        {
          success: false,
          error: error.message,
        },
        {
          status: 401,
        }
      );
    }

    if (error instanceof OrderError) {
      return NextResponse.json(
        {
          success: false,
          error: error.message,
          code: error.code,
        },
        {
          status: error.status,
        }
      );
    }

    return NextResponse.json(
      {
        success: false,
        error: "Order tracking failed",
      },
      {
        status: 500,
      }
    );
  }
}
