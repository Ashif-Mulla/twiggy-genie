
import { isIP } from "node:net";

export function getClientIdentifier(
  request: Request
): string {
  // Only use platform-provided forwarding headers
  // when running on the trusted hosting platform.

  if (process.env.VERCEL === "1") {
    const forwarded = request.headers.get(
      "x-vercel-forwarded-for"
    );

    const ip = forwarded?.trim();

    if (ip && isIP(ip) !== 0) {
      return `ip:${ip}`;
    }

    // Conservative shared limit when IP is unavailable.
    return "vercel:unknown-client";
  }

  // Local development uses a shared rate limit.
  // Do not trust arbitrary forwarded headers.

  return "local:shared-client";
}
