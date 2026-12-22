
import { NextResponse } from "next/server";
import { database } from "../../../../src/db/client";
import {
  requireUser,
  AuthError,
} from "../../../../src/auth/session";

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);

    const result = await database().user.updateMany({
      where: {
        id: user.id,
        tokenVersion: user.tokenVersion,
      },
      data: {
        tokenVersion: {
          increment: 1,
        },
      },
    });

    if (result.count !== 1) {
      return NextResponse.json(
        { error: "Token already revoked" },
        { status: 401 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        message: "Logout successful",
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      }
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: 401 }
      );
    }

    return NextResponse.json(
      { error: "Logout failed" },
      { status: 500 }
    );
  }
}

