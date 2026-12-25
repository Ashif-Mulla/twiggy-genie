// The fast path handles only unambiguous single-food, explicit portion requests.
// It uses the same authenticated MCP contracts as the LLM and never places an order.
import { cartToolOutput, previewOrderOutput, searchRestaurantsOutput } from "../mcp/schemas";
import type { Limits } from "./constraints";

export type PortionRequest = { dishName: string; quantity: number };
type Tool = "search_restaurants" | "view_cart" | "add_to_cart" | "preview_order";
type Invoke = (name: Tool, args: unknown) => Promise<{ok: boolean; data: unknown}>;
const words: Record<string, number> = {one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10};

export function parsePortionRequest(message: string): PortionRequest | undefined {
  const match = message.trim().replace(/[.!]$/, "").match(/^(?:(?:order|get me|i want)\s+)?([a-z][a-z ]{1,79}?)\s+for\s+(one|two|three|four|five|six|seven|eight|nine|ten|[1-9][0-9]?)\s*$/i);
  if (!match) return;
  const dishName = match[1].trim().toLowerCase();
  // Leave modifiers, dietary changes, negation and browsing to the general agent.
  if (/\b(?:and|or|not|no|without|with|under|within|budget|allergic|vegetarian|vegan|jain|find|show|search|recommend|suggest|cancel|remove|don't|do|please|food|dinner|lunch|breakfast|something|anything|make|get|order|want|it|meal)\b/.test(dishName)) return;
  return {dishName, quantity: words[match[2].toLowerCase()] ?? Number(match[2])};
}

export async function runPortionRequest(
  request: PortionRequest, profileBudget: number | null, limits: Limits,
  invoke: Invoke, emitPreview: (data: unknown) => void, shopping = false,
): Promise<string> {
  const cartResult = await invoke("view_cart", {});
  const initial = cartToolOutput.safeParse(cartResult.data);
  if (!cartResult.ok || !initial.success) return "I could not read your cart. Please review it before retrying.";
  if (initial.data.cart.items.length) return "Your cart already contains food. Would you like to add these portions to it, or start a new cart?";
  const budget = Math.min(profileBudget ?? Infinity, limits.budget ?? Infinity, (shopping ? null : initial.data.cart.budget) ?? Infinity);
  const perPortion = Math.floor(budget / request.quantity);
  if (perPortion < 1) return "Your current budget cannot cover that quantity. What quantity would you like instead?";
  const found = await invoke("search_restaurants", {
    ...limits, dishName: request.dishName, limit: 50,
    ...(Number.isFinite(perPortion) ? {budget: perPortion} : {}),
  });
  const search = searchRestaurantsOutput.safeParse(found.data);
  if (!found.ok || !search.success) return "I could not complete the food search. Please try again.";
  const candidate = search.data.restaurants.flatMap(r => r.dishes.map(d => ({dish:d,restaurant:r})))
    .find(({dish}) => dish.name.toLowerCase().includes(request.dishName) && dish.price * request.quantity <= budget);
  if (!candidate) return `No available catalogue match for ${request.quantity} portions of ${request.dishName} fits your current restrictions and budget. Would you like another dish?`;
  const added = await invoke("add_to_cart", {
    mode: "add", dishId: candidate.dish.id, quantity: request.quantity,
    expectedVersion: initial.data.cart.version, constraints: limits,
  });
  const cart = cartToolOutput.safeParse(added.data);
  if (!added.ok || !cart.success) return "I could not add the requested portions safely. Please review your cart and constraints.";
  const item = cart.data.cart.items[0];
  if (!cart.data.cart.valid || cart.data.cart.items.length !== 1 || item.dishId !== candidate.dish.id || item.quantity !== request.quantity) {
    return "Your cart does not match the requested quantity. Please review it before continuing.";
  }
  const ready = await invoke("preview_order", {});
  const preview = previewOrderOutput.safeParse(ready.data);
  if (!ready.ok || !preview.success || preview.data.preview.cartVersion !== cart.data.cart.version ||
      preview.data.preview.items.length !== 1 || preview.data.preview.items[0].dishId !== item.dishId ||
      preview.data.preview.items[0].quantity !== request.quantity) {
    return `Added ${item.quantity} × ${item.name} to the cart. Preview is unavailable or the cart changed; please review your cart and use checkout.`;
  }
  emitPreview(preview.data);
  return `Added ${item.quantity} × ${item.name} from ${item.restaurantName}. Total ₹${preview.data.preview.total}; estimated delivery ${preview.data.preview.etaMinutes} minutes. Review the approval card to continue. ${preview.data.requiresAdditionalConfirmation ? "This order requires an additional confirmation. " : ""}No order has been placed.`;
}
