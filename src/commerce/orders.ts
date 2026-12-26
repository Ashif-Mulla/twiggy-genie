import { getOrderStatus } from "./order-status";

import {
    createOrderSnapshot,
    assertSnapshotUnchanged,
  } from "./order-snapshot";


import { database } from "../db/client";

import { buildCart } from "./cart";

import {
    generateConfirmationToken,
    requiresAdditionalConfirmation,
    CONFIRMATION_STAGE,
    ConfirmationError,
    hashConfirmationToken,
    validateConfirmation,
} from "./confirmation";

export class OrderError extends Error {
  constructor(
    message: string,
    public code: string,
    public status = 409,
    public violations: string[] = []
  ) {
    super(message);
    this.name = "OrderError";
  }
}

// Group checkout holds the room row lock and validates members' independent
// baskets in the same transaction. Never import the group into a personal cart.
type GroupCheckout = {
  tx: Parameters<typeof buildCart>[0];
  cart: Awaited<ReturnType<typeof buildCart>>;
};
function checkoutTransaction<T>(group: GroupCheckout | undefined, work: (tx: GroupCheckout["tx"]) => Promise<T>) {
  return group ? work(group.tx) : database().$transaction(work, {isolationLevel: "Serializable"});
}

export async function previewOrder(
  userId: string, group?: GroupCheckout
) {


  try {
    return await checkoutTransaction(group,
      async (tx) => {
        const profile =
          await tx.userProfile.findUnique({
            where: { userId },
          });

        if (!profile) {
          throw new OrderError(
            "Profile not found",
            "PROFILE_NOT_FOUND",
            404
          );
        }

        const cart = group?.cart ?? await buildCart(
          tx,
          userId
        );

        if (cart.itemCount === 0) {
          throw new OrderError(
            "Cannot place an empty order",
            "EMPTY_CART"
          );
        }

        if (!cart.valid) {
          throw new OrderError(
            "Cart violates user constraints",
            "INVALID_CART",
            409,
            cart.violations
          );
        }

        if (
          cart.total === null ||
          !Number.isSafeInteger(cart.total) ||
          cart.total <= 0
        ) {
          throw new OrderError(
            "Invalid cart total",
            "INVALID_TOTAL"
          );
        }

        if (!cart.destination.addressId) {
          throw new OrderError(
            "A delivery address is required",
            "ADDRESS_REQUIRED",
            400
          );
        }

        const highValue =
          requiresAdditionalConfirmation(
            cart.total
          );

        const confirmation =
          generateConfirmationToken();

        const snapshot = createOrderSnapshot(
            cart,
            profile
        );

        await tx.orderConfirmation.create({
          data: {
            digest: confirmation.digest,

            userId,

            cartVersion: cart.version,

            profileRevision: profile.revision,

            stage: CONFIRMATION_STAGE.INITIAL,

            snapshot,

            expiresAt: confirmation.expiresAt,
          },
        });

        return {
          confirmationId: confirmation.token,

          expiresAt:
            confirmation.expiresAt.toISOString(),

          stage: CONFIRMATION_STAGE.INITIAL,

          requiresAdditionalConfirmation:
            highValue,

          requiresUserConsent: true,

          orderPlaced: false,

          preview: snapshot,

          message: highValue
            ? "Review this order. Additional confirmation is required because the total exceeds Rs. 2000."
            : "Review this order and explicitly confirm before placing it.",
        };
      }
      );
  } catch (error) {
    if (
      error instanceof OrderError ||
      error instanceof ConfirmationError
    ) {
      throw error;
    }

    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2034"
    ) {
      throw new OrderError(
        "Cart or profile changed. Request a new preview.",
        "CONCURRENT_UPDATE"
      );
    }

    throw error;
  }
}

export async function confirmHighValueOrder(
    userId: string,
    confirmationId: string,
    approved: boolean, group?: GroupCheckout
  ) {
    if (approved !== true) {
      throw new OrderError(
        "Explicit user approval is required",
        "CONSENT_REQUIRED",
        400
      );
    }

    const digest =
      hashConfirmationToken(confirmationId);



    try {
      return await checkoutTransaction(group,
        async (tx) => {
          const confirmation =
            await tx.orderConfirmation.findUnique({
              where: { digest },
            });

          if (
            !confirmation ||
            confirmation.userId !== userId
          ) {
            throw new OrderError(
              "Confirmation not found",
              "INVALID_CONFIRMATION",
              404
            );
          }

          const profile =
            await tx.userProfile.findUnique({
              where: { userId },
            });

          if (!profile) {
            throw new OrderError(
              "Profile not found",
              "PROFILE_NOT_FOUND",
              404
            );
          }

          const cart = group?.cart ?? await buildCart(
            tx,
            userId
          );

          validateConfirmation(
            confirmation,
            {
              token: confirmationId,
              userId,
              cartVersion: cart.version,
              profileRevision: profile.revision,
              requiredStage:
                CONFIRMATION_STAGE.INITIAL,
            }
          );

          const snapshot =
            createOrderSnapshot(cart, profile);

          assertSnapshotUnchanged(
            confirmation.snapshot,
            snapshot
          );

          if (
            !requiresAdditionalConfirmation(
              snapshot.total
            )
          ) {
            throw new OrderError(
              "Additional confirmation is not required",
              "ADDITIONAL_CONFIRMATION_NOT_REQUIRED"
            );
          }

          const now = new Date();

          const consumed =
            await tx.orderConfirmation.updateMany({
              where: {
                digest,
                userId,
                stage:
                  CONFIRMATION_STAGE.INITIAL,
                consumedAt: null,
                expiresAt: {
                  gt: now,
                },
              },
              data: {
                consumedAt: now,
              },
            });

          if (consumed.count !== 1) {
            throw new OrderError(
              "Confirmation expired or already used",
              "CONFIRMATION_UNAVAILABLE"
            );
          }

          const nextConfirmation =
            generateConfirmationToken(now);

          await tx.orderConfirmation.create({
            data: {
              digest: nextConfirmation.digest,

              userId,

              cartVersion: cart.version,

              profileRevision:
                profile.revision,

              stage:
                CONFIRMATION_STAGE.FINAL,

              snapshot,

              expiresAt:
                nextConfirmation.expiresAt,
            },
          });

          return {
            confirmationId:
              nextConfirmation.token,

            expiresAt:
              nextConfirmation.expiresAt.toISOString(),

            stage:
              CONFIRMATION_STAGE.FINAL,

            requiresAdditionalConfirmation:
              false,

            requiresUserConsent: true,

            orderPlaced: false,

            preview: snapshot,

            message:
              "High-value order acknowledged. Final explicit approval is required before placing the order.",
          };
        }
      );
    } catch (error) {
      if (
        error instanceof OrderError ||
        error instanceof ConfirmationError
      ) {
        throw error;
      }

      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "P2034"
      ) {
        throw new OrderError(
          "Concurrent update detected. Request a new preview.",
          "CONCURRENT_UPDATE"
        );
      }

      throw error;
    }
  }


  export async function placeOrder(
    userId: string,
    confirmationId: string,
    approved: boolean, group?: GroupCheckout
  ) {
    if (approved !== true) {
      throw new OrderError(
        "Explicit user approval is required",
        "CONSENT_REQUIRED",
        400
      );
    }

    const digest =
      hashConfirmationToken(confirmationId);



    try {
      return await checkoutTransaction(group,
        async (tx) => {
          // 1. Retrieve confirmation

          const confirmation =
            await tx.orderConfirmation.findUnique({
              where: { digest },
            });

          if (
            !confirmation ||
            confirmation.userId !== userId
          ) {
            throw new OrderError(
              "Confirmation not found",
              "INVALID_CONFIRMATION",
              404
            );
          }

          // 2. Retrieve current user profile

          const profile =
            await tx.userProfile.findUnique({
              where: { userId },
            });

          if (!profile) {
            throw new OrderError(
              "Profile not found",
              "PROFILE_NOT_FOUND",
              404
            );
          }

          // 3. Rebuild and validate current cart

          const cart = group?.cart ?? await buildCart(
            tx,
            userId
          );

          // 4. Determine required confirmation stage

          const highValue =
            requiresAdditionalConfirmation(
              cart.total ?? 0
            );

          const requiredStage = highValue
            ? CONFIRMATION_STAGE.FINAL
            : CONFIRMATION_STAGE.INITIAL;

          // 5. Validate confirmation

          validateConfirmation(
            confirmation,
            {
              token: confirmationId,
              userId,
              cartVersion: cart.version,
              profileRevision: profile.revision,
              requiredStage,
            }
          );

          // 6. Revalidate complete order snapshot

          const snapshot =
            createOrderSnapshot(cart, profile);

          assertSnapshotUnchanged(
            confirmation.snapshot,
            snapshot
          );

          // 7. Lock the current profile revision

          const profileGuard =
            await tx.userProfile.updateMany({
              where: {
                userId,
                revision: profile.revision,
              },
              data: {
                revision: profile.revision,
              },
            });

          if (profileGuard.count !== 1) {
            throw new OrderError(
              "Profile changed. Request a new preview.",
              "PROFILE_CHANGED"
            );
          }

          // 8. Atomically claim the cart version

          const cartGuard =
            group ? { count: 1 } : await tx.cart.updateMany({
              where: {
                userId,
                version: cart.version,
              },
              data: {
                version: {
                  increment: 1,
                },
                constraints: {},
              },
            });

          if (cartGuard.count !== 1) {
            throw new OrderError(
              "Cart changed. Request a new preview.",
              "CART_CHANGED"
            );
          }

          // 9. Calculate simulated delivery timestamps

          const now = new Date();

          const preparationMinutes =
            Math.max(
              0,
              ...cart.deliveries.map(
                (delivery) =>
                  delivery.preparationMinutes
              )
            );

          const dispatchAt = new Date(
            now.getTime() +
              preparationMinutes * 60_000
          );

          const etaAt = new Date(
            now.getTime() +
              snapshot.etaMinutes * 60_000
          );

          // 10. Consume confirmation exactly once

          const consumed =
            await tx.orderConfirmation.updateMany({
              where: {
                digest,
                userId,
                stage: requiredStage,
                cartVersion: cart.version,
                profileRevision: profile.revision,
                consumedAt: null,
                expiresAt: {
                  gt: now,
                },
              },
              data: {
                consumedAt: now,
              },
            });

          if (consumed.count !== 1) {
            throw new OrderError(
              "Confirmation expired or already used",
              "CONFIRMATION_UNAVAILABLE"
            );
          }

          // 11. Create permanent order

          const order = await tx.order.create({
            data: {
              userId,

              confirmationDigest: digest,

              total: snapshot.total,

              destination:
                snapshot.destination,

              placedAt: now,

              dispatchAt,

              etaAt,

              items: {
                create: snapshot.items.map(
                  (item) => ({
                    dishId: item.dishId,
                    name: item.name,
                    unitPrice: item.unitPrice,
                    quantity: item.quantity,
                  })
                ),
              },

              events: {
                create: {
                  status: "PLACED",
                  at: now,
                },
              },
            },

            include: {
              items: true,
              events: true,
            },
          });

          // 12. Clear purchased cart items

          if (!group) await tx.cartItem.deleteMany({
            where: {
              userId,
            },
          });

          // 13. Invalidate other outstanding previews

          if (!group) await tx.orderConfirmation.updateMany({
            where: {
              userId,
              consumedAt: null,
              cartVersion: cart.version,
            },
            data: {
              consumedAt: now,
            },
          });

          // 14. Return successful order

          return {
            orderPlaced: true,

            orderId: order.id,

            status: "PLACED",

            total: order.total,

            currency: "INR",

            items: order.items,

            destination: order.destination,

            placedAt:
              order.placedAt.toISOString(),

            dispatchAt:
              order.dispatchAt.toISOString(),

            etaAt:
              order.etaAt.toISOString(),

            etaMinutes: snapshot.etaMinutes,

            cartCleared: !group,

            message:
              "Order placed successfully.",
          };
        }
      );
    } catch (error) {
      if (
        error instanceof OrderError ||
        error instanceof ConfirmationError
      ) {
        throw error;
      }

      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error
      ) {
        if (error.code === "P2034") {
          throw new OrderError(
            "Concurrent update detected. Check your orders before requesting a new preview.",
            "CONCURRENT_UPDATE"
          );
        }

        if (error.code === "P2002") {
          throw new OrderError(
            "Order confirmation has already been used",
            "DUPLICATE_ORDER"
          );
        }
      }

      throw error;
    }
  }


  export async function trackOrder(
    userId: string,
    orderId: string
  ) {
    const db = database();

    try {
      return await db.$transaction(
        async (tx) => {
          const order =
            await tx.order.findFirst({
              where: {
                id: orderId,
                userId,
              },

              include: {
                items: true,
              },
            });

          if (!order) {
            throw new OrderError(
              "Order not found",
              "ORDER_NOT_FOUND",
              404
            );
          }

          const now = new Date();

          const tracking = getOrderStatus(
            order,
            now
          );

          // Persist all reached status events.
          // The composite primary key prevents
          // duplicate events.

          await tx.orderStatusEvent.createMany({
            data: tracking.history.map(
              (event) => ({
                orderId: order.id,
                status: event.status,
                at: event.at,
              })
            ),

            skipDuplicates: true,
          });

          return {
            orderId: order.id,

            status: tracking.status,

            statusUpdatedAt:
              tracking.statusUpdatedAt
                .toISOString(),

            total: order.total,

            currency: "INR",

            items: order.items,

            destination: order.destination,

            placedAt:
              order.placedAt.toISOString(),

            dispatchAt:
              order.dispatchAt.toISOString(),

            etaAt:
              order.etaAt.toISOString(),

            cancelledAt:
              order.cancelledAt
                ?.toISOString() ?? null,

            remainingMinutes:
              tracking.remainingMinutes,

            canCancel:
              tracking.canCancel,

            isTerminal:
              tracking.isTerminal,

            history: tracking.history.map(
              (event) => ({
                status: event.status,
                at: event.at.toISOString(),
              })
            ),

            nextEvent: tracking.nextEvent
              ? {
                  status:
                    tracking.nextEvent.status,

                  at:
                    tracking.nextEvent.at
                      .toISOString(),
                }
              : null,
          };
        },
        {
          isolationLevel: "Serializable",
        }
      );
    } catch (error) {
      if (error instanceof OrderError) {
        throw error;
      }

      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "P2034"
      ) {
        throw new OrderError(
          "Order updated concurrently. Retry tracking.",
          "CONCURRENT_UPDATE",
          409
        );
      }

      throw error;
    }
  }






  export async function cancelOrder(
    userId: string,
    orderId: string
  ) {
    const db = database();

    try {
      return await db.$transaction(
        async (tx) => {
          // Retrieve only the user's own order

          const order = await tx.order.findFirst({
            where: {
              id: orderId,
              userId,
            },
          });

          if (!order) {
            throw new OrderError(
              "Order not found",
              "ORDER_NOT_FOUND",
              404
            );
          }

          // Prevent duplicate cancellation

          if (order.cancelledAt !== null) {
            throw new OrderError(
              "Order is already cancelled",
              "ORDER_ALREADY_CANCELLED",
              409
            );
          }

          const now = new Date();

          const tracking = getOrderStatus(
            order,
            now
          );

          // Cancellation is allowed only
          // before dispatch

          if (!tracking.canCancel) {
            throw new OrderError(
              "Order cannot be cancelled after dispatch",
              "CANCELLATION_NOT_ALLOWED",
              409
            );
          }

          // Atomically cancel the order

          const updated = await tx.order.updateMany({
            where: {
              id: orderId,
              userId,
              cancelledAt: null,
              dispatchAt: {
                gt: now,
              },
            },

            data: {
              cancelledAt: now,
            },
          });

          if (updated.count !== 1) {
            throw new OrderError(
              "Order cancellation is no longer available",
              "CANCELLATION_FAILED",
              409
            );
          }

          // Recalculate final status history

          const cancelledTracking = getOrderStatus(
            {
              ...order,
              cancelledAt: now,
            },
            now
          );

          // Persist reached events and cancellation

          await tx.orderStatusEvent.createMany({
            data: cancelledTracking.history.map(
              (event) => ({
                orderId: order.id,
                status: event.status,
                at: event.at,
              })
            ),

            skipDuplicates: true,
          });

          return {
            orderId: order.id,

            status: "CANCELLED",

            cancelledAt: now.toISOString(),

            total: order.total,

            currency: "INR",

            canCancel: false,

            isTerminal: true,

            remainingMinutes: 0,

            history: cancelledTracking.history.map(
              (event) => ({
                status: event.status,
                at: event.at.toISOString(),
              })
            ),

            message: "Order cancelled successfully.",
          };
        },

        {
          isolationLevel: "Serializable",
        }
      );
    } catch (error) {
      if (error instanceof OrderError) {
        throw error;
      }

      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "P2034"
      ) {
        throw new OrderError(
          "Order updated concurrently. Check order status and retry.",
          "CONCURRENT_UPDATE",
          409
        );
      }

      throw error;
    }
  }

  export type OrderHistoryFilter =
  | "ALL"
  | "ACTIVE"
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export interface OrderHistoryOptions {
  status?: OrderHistoryFilter;
  limit?: number;
  offset?: number;
}

export async function listOrders(
  userId: string,
  options: OrderHistoryOptions = {}
) {
  const db = database();

  const status = options.status ?? "ALL";
  const limit = options.limit ?? 20;
  const offset = options.offset ?? 0;

  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 50 ||
    !Number.isInteger(offset) ||
    offset < 0
  ) {
    throw new OrderError(
      "Invalid pagination parameters",
      "INVALID_PAGINATION",
      400
    );
  }

  const orders = await db.order.findMany({
    where: {
      userId,
    },

    include: {
      items: true,
    },

    orderBy: [
      { placedAt: "desc" },
      { id: "desc" },
    ],
  });

  const now = new Date();

  const results = orders.map((order) => {
    const tracking = getOrderStatus(
      order,
      now
    );

    return {
      orderId: order.id,

      status: tracking.status,

      total: order.total,

      currency: "INR",

      itemCount: order.items.reduce(
        (sum, item) => sum + item.quantity,
        0
      ),

      items: order.items.map((item) => ({
        dishId: item.dishId,
        name: item.name,
        unitPrice: item.unitPrice,
        quantity: item.quantity,
        subtotal:
          item.unitPrice * item.quantity,
      })),

      destination: order.destination,

      placedAt:
        order.placedAt.toISOString(),

      dispatchAt:
        order.dispatchAt.toISOString(),

      etaAt:
        order.etaAt.toISOString(),

      cancelledAt:
        order.cancelledAt?.toISOString()
        ?? null,

      remainingMinutes:
        tracking.remainingMinutes,

      canCancel: tracking.canCancel,

      isTerminal: tracking.isTerminal,
    };
  });

  const filtered = results.filter(
    (order) => {
      if (status === "ALL") {
        return true;
      }

      if (status === "ACTIVE") {
        return !order.isTerminal;
      }

      return order.status === status;
    }
  );

  const summary = {
    totalOrders: results.length,

    activeOrders: results.filter(
      (order) => !order.isTerminal
    ).length,

    deliveredOrders: results.filter(
      (order) =>
        order.status === "DELIVERED"
    ).length,

    cancelledOrders: results.filter(
      (order) =>
        order.status === "CANCELLED"
    ).length,

    deliveredOrderValue: results
      .filter(
        (order) =>
          order.status === "DELIVERED"
      )
      .reduce(
        (sum, order) => sum + order.total,
        0
      ),

    currency: "INR",
  };

  return {
    summary,

    filter: status,

    pagination: {
      limit,
      offset,
      total: filtered.length,

      hasMore:
        offset + limit < filtered.length,
    },

    orders: filtered.slice(
      offset,
      offset + limit
    ),
  };
}
