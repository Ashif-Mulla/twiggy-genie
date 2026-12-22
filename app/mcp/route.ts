import {
    enforceRateLimit,
    RateLimitError,
    rateLimitHeaders,
  } from "../../src/security/rate-limit";
import { NextResponse } from "next/server";

import {
  WebStandardStreamableHTTPServerTransport,
} from "@modelcontextprotocol/server";

import {
  requireUser,
  AuthError,
} from "../../src/auth/session";

import {
  createTwiggyMcpServer,
} from "../../src/mcp/server";

import {
  validateOrigin,
  readLimitedBody,
  RequestSecurityError,
  MAX_MCP_BODY_BYTES,
  safeErrorLog,
} from "../../src/security/request";

export const runtime = "nodejs";

export const dynamic = "force-dynamic";

function securityErrorResponse(error: unknown): Response {
    if (error instanceof RateLimitError) {
        return NextResponse.json(
          {
            error: error.message,
            code: error.code,
          },
          {
            status: 429,
            headers: {
              ...rateLimitHeaders(error.result),
              "Cache-Control": "no-store",
            },
          }
        );
      }
  if (error instanceof AuthError) {
    return NextResponse.json(
      {
        error: "Unauthorized",
      },
      {
        status: 401,
        headers: {
          "WWW-Authenticate": "Bearer",
          "Cache-Control": "no-store",
        },
      }
    );
  }

  if (error instanceof RequestSecurityError) {
    return NextResponse.json(
      {
        error: error.message,
        code: error.code,
      },
      {
        status: error.status,
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  }

  safeErrorLog("MCP_REQUEST_ERROR", error);

  return NextResponse.json(
    {
      error: "MCP request failed",
    },
    {
      status: 500,
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
}

export async function POST(
  request: Request
): Promise<Response> {
  try {
    // Validate browser origin.

    validateOrigin(request);

    // Authenticate every MCP request.

    const user = await requireUser(request);
    const rateLimit = await enforceRateLimit(
        "mcp",
        user.id
      );
    // Validate request content type.

    const contentType = (
      request.headers.get("content-type") ?? ""
    )
      .split(";")[0]
      .trim()
      .toLowerCase();

    if (contentType !== "application/json") {
      throw new RequestSecurityError(
        "Content-Type must be application/json",
        415,
        "UNSUPPORTED_MEDIA_TYPE"
      );
    }

    // Enforce request body size limit.

    const body = await readLimitedBody(
      request,
      MAX_MCP_BODY_BYTES
    );

    // Reconstruct request for MCP transport.

    const headers = new Headers(request.headers);

    headers.delete("content-length");
    headers.delete("transfer-encoding");

    const safeRequest = new Request(
      request.url,
      {
        method: "POST",
        headers,
        body: Uint8Array.from(body),
        signal: request.signal,
      }
    );

    // Create isolated authenticated MCP server.

    const server = createTwiggyMcpServer(
      user.id
    );

    const transport =
      new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });

    try {
      await server.connect(transport);

      const response =
        await transport.handleRequest(
          safeRequest
        );

      const responseHeaders = new Headers(
        response.headers
      );
      for (const [key, value] of Object.entries(
        rateLimitHeaders(rateLimit)
      )) {
        responseHeaders.set(key, value);
      }
      responseHeaders.set(
        "Cache-Control",
        "no-store"
      );

      responseHeaders.set(
        "X-Content-Type-Options",
        "nosniff"
      );

      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers: responseHeaders,
      });
    } finally {
      await server.close();
    }
  } catch (error) {
    return securityErrorResponse(error);
  }
}

export async function GET(
  request: Request
): Promise<Response> {
  try {
    validateOrigin(request);

    await requireUser(request);

    return new Response(null, {
      status: 405,
      headers: {
        Allow: "POST",
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return securityErrorResponse(error);
  }
}

export const DELETE = GET;
