import { readLimitedJson, RequestSecurityError } from "../../../src/security/request";

import { NextResponse } from "next/server";
import { z } from "zod";
import { database } from "../../../src/db/client";
import {
  requireUser,
  AuthError,
} from "../../../src/auth/session";

const addressSchema = z.object({
  label: z.string().trim().min(1).max(100),
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
}).strict();

function handleError(error: unknown) {
  if (error instanceof RequestSecurityError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
  if (error instanceof AuthError) {
    return NextResponse.json(
      { error: error.message },
      { status: 401 }
    );
  }

  return NextResponse.json(
    { error: "Address operation failed" },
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
      { success: true, addresses },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    const body = await readLimitedJson(request);
    const parsed = addressSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid address data" },
        { status: 400 }
      );
    }

    const address = await database().address.create({
      data: {
        userId: user.id,
        ...parsed.data,
      },
    });

    return NextResponse.json(
      {
        success: true,
        message: "Address created",
        address,
      },
      {
        status: 201,
        headers: { "Cache-Control": "no-store" },
      }
    );
  } catch (error) {
    return handleError(error);
  }
}
