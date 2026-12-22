
import { NextResponse } from "next/server";

import { z } from "zod";

import {
  requireUser,
  AuthError,
} from "../../../src/auth/session";

import {
  listOrders,
  OrderError,
} from "../../../src/commerce/orders";

export const dynamic = "force-dynamic";

const historySchema = z.object({
  status: z.enum([
    "ALL",
    "ACTIVE",
    "PLACED",
    "ACCEPTED",
    "PREPARING",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
    "CANCELLED",
  ]).default("ALL"),

  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(50)
    .default(20),

  offset: z.coerce
    .number()
    .int()
    .min(0)
    .max(100000)
    .default(0),
}).strict();

export async function GET(
  request: Request
) {
  try {
    const user = await requireUser(request);

    const url = new URL(request.url);

    const parsed = historySchema.safeParse(
      Object.fromEntries(
        url.searchParams.entries()
      )
    );

    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,

          error: "Invalid order history filters",

          code: "INVALID_FILTERS",
        },

        {
          status: 400,
        }
      );
    }

    const result = await listOrders(
      user.id,
      parsed.data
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
        },

        { status: error.status }
      );
    }

    return NextResponse.json(
      {
        success: false,

        error: "Unable to retrieve order history",
      },

      { status: 500 }
    );
  }
}
