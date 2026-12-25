
export const MAX_MCP_BODY_BYTES = 64 * 1024;

export const MAX_API_BODY_BYTES = 16 * 1024;

export class RequestSecurityError extends Error {
  constructor(
    message: string,
    public status: number,
    public code: string
  ) {
    super(message);
    this.name = "RequestSecurityError";
  }
}

export function isAllowedOrigin(
  origin: string | null,
  requestUrl: string,
  allowedOrigins: string[] = []
): boolean {
  // Non-browser MCP clients may omit Origin.
  if (origin === null) {
    return true;
  }

  if (origin === "null") {
    return false;
  }

  try {
    const parsedOrigin = new URL(origin);

    if (
      parsedOrigin.protocol !== "http:" &&
      parsedOrigin.protocol !== "https:"
    ) {
      return false;
    }

    if (parsedOrigin.origin !== origin) {
      return false;
    }

    const expected = new URL(requestUrl);
    const expectedOrigin = expected.origin;
    // Next may canonicalize a loopback address to localhost when constructing
    // its request URL. Permit only equivalent loopback origins on the exact
    // protocol and port, never arbitrary host or forwarded-host headers.
    const loopbackHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
    const sameLoopback = loopbackHosts.has(parsedOrigin.hostname) &&
      loopbackHosts.has(expected.hostname) &&
      parsedOrigin.protocol === expected.protocol &&
      parsedOrigin.port === expected.port;

    return (
      origin === expectedOrigin ||
      sameLoopback ||
      allowedOrigins.includes(origin)
    );
  } catch {
    return false;
  }
}

export function validateOrigin(
  request: Request
): void {
  const allowedOrigins = (
    process.env.MCP_ALLOWED_ORIGINS ?? ""
  )
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (
    !isAllowedOrigin(
      request.headers.get("origin"),
      request.url,
      allowedOrigins
    )
  ) {
    throw new RequestSecurityError(
      "Origin not allowed",
      403,
      "ORIGIN_NOT_ALLOWED"
    );
  }
}

export async function readLimitedBody(
  request: Request,
  maxBytes: number
): Promise<Uint8Array> {
  if (
    !Number.isSafeInteger(maxBytes) ||
    maxBytes <= 0
  ) {
    throw new Error("Invalid body size limit");
  }

  const contentLength =
    request.headers.get("content-length");

  if (contentLength !== null) {
    if (!/^\d+$/.test(contentLength)) {
      throw new RequestSecurityError(
        "Invalid Content-Length",
        400,
        "INVALID_CONTENT_LENGTH"
      );
    }

    if (Number(contentLength) > maxBytes) {
      throw new RequestSecurityError(
        "Request body too large",
        413,
        "PAYLOAD_TOO_LARGE"
      );
    }
  }

  if (!request.body) {
    return new Uint8Array();
  }

  const reader = request.body.getReader();

  const chunks: Uint8Array[] = [];

  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } =
        await reader.read();

      if (done) {
        break;
      }

      totalBytes += value.byteLength;

      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);

        throw new RequestSecurityError(
          "Request body too large",
          413,
          "PAYLOAD_TOO_LARGE"
        );
      }

      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const result = new Uint8Array(totalBytes);

  let offset = 0;

  for (const chunk of chunks) {
    result.set(chunk, offset);

    offset += chunk.byteLength;
  }

  return result;
}

export async function readLimitedJson(
  request: Request,
  maxBytes = MAX_API_BODY_BYTES
): Promise<unknown> {
  const contentType =
    request.headers.get("content-type") ?? "";

  const mediaType = contentType
    .split(";")[0]
    .trim()
    .toLowerCase();

  if (mediaType !== "application/json") {
    throw new RequestSecurityError(
      "Content-Type must be application/json",
      415,
      "UNSUPPORTED_MEDIA_TYPE"
    );
  }

  const body = await readLimitedBody(
    request,
    maxBytes
  );

  try {
    const text = new TextDecoder(
      "utf-8",
      { fatal: true }
    ).decode(body);

    return JSON.parse(text);
  } catch {
    throw new RequestSecurityError(
      "Invalid JSON request",
      400,
      "INVALID_JSON"
    );
  }
}

export function safeErrorLog(
  scope: string,
  error: unknown
): void {
  const category =
    error instanceof RequestSecurityError
      ? error.code
      : "UNEXPECTED_ERROR";

  // Never log raw request bodies, tokens,
  // database URLs or error stack traces.

  console.error(`[${scope}]`, {
    category,
    timestamp: new Date().toISOString(),
  });
}
