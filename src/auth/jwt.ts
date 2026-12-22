
import { SignJWT, jwtVerify } from "jose";

const ISSUER = "twiggy-genie";
const AUDIENCE = "twiggy-api";

function getSecret(): Uint8Array {
  const secret = process.env.JWT_SECRET;

  if (!secret || !/^[a-f0-9]{64}$/i.test(secret)) {
    throw new Error("JWT_SECRET is missing or invalid");
  }

  return Buffer.from(secret, "hex");
}

export async function createToken(
  userId: string,
  tokenVersion: number
): Promise<string> {
  return new SignJWT({ tokenVersion })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(userId)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime("24h")
    .sign(getSecret());
}

export async function verifyToken(token: string) {
  const { payload } = await jwtVerify(token, getSecret(), {
    issuer: ISSUER,
    audience: AUDIENCE,
    algorithms: ["HS256"],
    requiredClaims: ["sub", "iat", "exp", "tokenVersion"],
  });

  if (
    !payload.sub ||
    typeof payload.tokenVersion !== "number" ||
    !Number.isSafeInteger(payload.tokenVersion) ||
    payload.tokenVersion < 0
  ) {
    throw new Error("Invalid token");
  }

  return {
    userId: payload.sub,
    tokenVersion: payload.tokenVersion,
  };
}

