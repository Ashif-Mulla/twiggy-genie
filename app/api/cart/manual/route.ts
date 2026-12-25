import { requireUser, AuthError } from "../../../../src/auth/session";
import { CartError, cartActionSchema, getCart, mutateCart } from "../../../../src/commerce/cart";
import { readLimitedJson, validateOrigin, RequestSecurityError } from "../../../../src/security/request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
function failure(error: unknown) {
  if (error instanceof AuthError) return reply({error: "Unauthorized"}, 401);
  if (error instanceof RequestSecurityError) return reply({error: error.message}, error.status);
  if (error instanceof CartError) return reply({error: error.message, violations: error.violations}, error.status);
  return reply({error: "Cart operation failed. Please refresh and try again."}, 500);
}
export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    if (!user.email) return reply({error: "Sign in to use manual shopping"}, 403);
    return reply({success: true, cart: await getCart(user.id)});
  } catch (error) { return failure(error); }
}
export async function POST(request: Request) {
  try {
    validateOrigin(request);
    const user = await requireUser(request);
    if (!user.email) return reply({error: "Sign in to use manual shopping"}, 403);
    const parsed = cartActionSchema.safeParse(await readLimitedJson(request));
    if (!parsed.success || ("constraints" in parsed.data && parsed.data.constraints !== undefined))
      return reply({error: "Invalid manual cart action"}, 400);
    const cart = await mutateCart(user.id, parsed.data, undefined, "manual", user.tokenVersion);
    return reply({success: true, message: "Cart updated", cart});
  } catch (error) { return failure(error); }
}
