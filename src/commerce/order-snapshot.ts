


import { isDeepStrictEqual } from "node:util";

import type { buildCart } from "./cart";

import {
  requiresAdditionalConfirmation,
  ConfirmationError,
} from "./confirmation";

type ValidatedCart = Awaited<
  ReturnType<typeof buildCart>
>;

interface OrderProfile {
  revision: number;
  diet: string;
  city: string;
  allergens: string[];
  budget: number | null;
}

export function createOrderSnapshot(
  cart: ValidatedCart,
  profile: OrderProfile
) {
  if (cart.itemCount === 0) {
    throw new ConfirmationError(
      "Cannot place an empty order",
      "EMPTY_CART"
    );
  }

  if (!cart.valid) {
    throw new ConfirmationError(
      "Cart violates user constraints",
      "INVALID_CART"
    );
  }

  if (
    cart.total === null ||
    !Number.isSafeInteger(cart.total) ||
    cart.total <= 0
  ) {
    throw new ConfirmationError(
      "Invalid order total",
      "INVALID_TOTAL"
    );
  }

  if (!cart.destination.addressId) {
    throw new ConfirmationError(
      "A delivery address is required",
      "ADDRESS_REQUIRED",
      400
    );
  }

  return {
    cartVersion: cart.version,

    profileRevision: profile.revision,

    items: cart.items.map((item) => ({
      dishId: item.dishId,
      name: item.name,
      restaurantId: item.restaurantId,
      restaurantName: item.restaurantName,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      subtotal: item.subtotal,
    })),

    total: cart.total,

    currency: "INR",

    destination: cart.destination,

    etaMinutes: cart.etaMinutes,

    constraints: cart.constraints,

    profile: {
      diet: profile.diet,
      city: profile.city,
      allergens: profile.allergens,
      budget: profile.budget,
    },

    requiresAdditionalConfirmation:
      requiresAdditionalConfirmation(
        cart.total
      ),
  };
}

export type OrderSnapshot = ReturnType<
  typeof createOrderSnapshot
>;

export function snapshotsMatch(
  savedSnapshot: unknown,
  currentSnapshot: unknown
): boolean {
  if (
    savedSnapshot === null ||
    currentSnapshot === null ||
    typeof savedSnapshot !== "object" ||
    typeof currentSnapshot !== "object" ||
    Array.isArray(savedSnapshot) ||
    Array.isArray(currentSnapshot)
  ) {
    return false;
  }

  return isDeepStrictEqual(
    savedSnapshot,
    currentSnapshot
  );
}

export function assertSnapshotUnchanged(
  savedSnapshot: unknown,
  currentSnapshot: OrderSnapshot
): void {
  if (
    !snapshotsMatch(
      savedSnapshot,
      currentSnapshot
    )
  ) {
    throw new ConfirmationError(
      "Order details changed. Request a new preview.",
      "ORDER_SNAPSHOT_CHANGED",
      409
    );
  }
}
