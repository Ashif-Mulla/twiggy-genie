
import { verifyToken } from "./jwt";
import { database } from "../db/client";

export class AuthError extends Error {
  constructor(message = "Unauthorized") {
    super(message);
    this.name = "AuthError";
  }
}

export async function requireUser(request: Request) {
  const authorization = request.headers.get("authorization");

  if (!authorization) {
    throw new AuthError("Authorization header missing");
  }

  const match = authorization.match(/^Bearer ([^\s]+)$/i);

  if (!match) {
    throw new AuthError("Invalid authorization header");
  }

  const token = match[1];

  let claims: Awaited<ReturnType<typeof verifyToken>>;

  try {
    claims = await verifyToken(token);
  } catch {
    throw new AuthError("Invalid or expired token");
  }

  const user = await database().user.findUnique({
    where: {
      id: claims.userId,
    },
    select: {
      id: true,
      email: true,
      tokenVersion: true,
      profile: true,
    },
  });

  if (!user) {
    throw new AuthError("User not found");
  }

  if (user.tokenVersion !== claims.tokenVersion) {
    throw new AuthError("Token revoked");
  }

  return user;
}

