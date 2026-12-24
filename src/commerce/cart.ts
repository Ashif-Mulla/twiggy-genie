
import { z } from "zod";

import { database } from "../db/client";

import {
  validateDish,
  validateCartBudget,
  getEffectiveBudget,
} from "./safety";

import {
  estimateCartDelivery,
  meetsDeliveryDeadline,
} from "./eta";

import {
  normalizeAllergens,
} from "./allergens";

import {
  CITY_COORDINATES,
  isSupportedCity,
} from "./cities";

export const cartConstraintsSchema = z.object({
  budget: z.number().int().positive()
    .max(100000).optional(),

  minSpiceLevel: z.number().int()
    .min(0).max(5).optional(),

  maxEtaMinutes: z.number().int()
    .positive().max(1440).optional(),

  allergens: z.array(
    z.string().trim().min(1).max(50)
  ).max(30).optional(),

  addressId: z.string().uuid().optional(),
}).strict();

export type CartConstraints = z.infer<
  typeof cartConstraintsSchema
>;

export class CartError extends Error {
  constructor(
    message: string,
    public status = 409,
    public violations: string[] = []
  ) {
    super(message);
    this.name = "CartError";
  }
}

export const cartActionSchema =
  z.discriminatedUnion("action", [
    z.object({
      action: z.literal("add"),
      dishId: z.string().min(1).max(100),
      quantity: z.number().int().min(1).max(100),
      constraints: cartConstraintsSchema.optional(),
    }).strict(),

    z.object({
      action: z.literal("update"),
      dishId: z.string().min(1).max(100),
      quantity: z.number().int().min(1).max(100),
      constraints: cartConstraintsSchema.optional(),
    }).strict(),

    z.object({
      action: z.literal("remove"),
      dishId: z.string().min(1).max(100),
    }).strict(),

    z.object({
      action: z.literal("select_address"),
      addressId: z.string().uuid(),
    }).strict(),

    z.object({
      action: z.literal("clear"),
    }).strict(),
  ]);

export type CartAction = z.infer<
  typeof cartActionSchema
>;

function mergeConstraints(
  previous: CartConstraints,
  incoming: CartConstraints = {}
): CartConstraints {
  const budget = getEffectiveBudget(
    previous.budget ?? null,
    incoming.budget
  );

  const spice = Math.max(
    previous.minSpiceLevel ?? 0,
    incoming.minSpiceLevel ?? 0
  );

  const deadlines = [
    previous.maxEtaMinutes,
    incoming.maxEtaMinutes,
  ].filter(
    (value): value is number =>
      value !== undefined
  );

  const addressId =
    incoming.addressId ?? previous.addressId;

  return {
    ...(budget !== null ? { budget } : {}),

    minSpiceLevel: spice,

    allergens: normalizeAllergens([
      ...(previous.allergens ?? []),
      ...(incoming.allergens ?? []),
    ]),

    ...(deadlines.length
      ? {
          maxEtaMinutes: Math.min(...deadlines),
        }
      : {}),

    ...(addressId ? { addressId } : {}),
  };
}

type Transaction = Parameters<
  Parameters<
    ReturnType<typeof database>["$transaction"]
  >[0]
>[0];

export async function buildCart(
  tx: Transaction,
  userId: string
) {
  const profile = await tx.userProfile.findUnique({
    where: { userId },
  });

  if (!profile) {
    throw new CartError("Profile not found", 404);
  }

  const cart = await tx.cart.findUnique({
    where: { userId },

    include: {
      items: {
        include: {
          dish: {
            include: {
              restaurant: true,
            },
          },
        },
        orderBy: {
          dishId: "asc",
        },
      },
    },
  });

  if (!cart) {
    throw new CartError("Cart not found", 404);
  }

  const constraints = cartConstraintsSchema.parse(
    cart.constraints ?? {}
  );

  if (!isSupportedCity(profile.city)) {
    throw new CartError("Unsupported city", 400);
  }

  const address = await tx.address.findFirst({
    where: {
      userId,

      ...(constraints.addressId
        ? { id: constraints.addressId }
        : {}),
    },
    orderBy: { id: "asc" },
  });

  if (constraints.addressId && !address) {
    throw new CartError("Address not found", 404);
  }

  const destination = address
    ? { lat: address.lat, lng: address.lng }
    : CITY_COORDINATES[profile.city];

  const violations: string[] = [];

  for (const item of cart.items) {
    const result = validateDish(
      profile,
      item.dish,
      item.dish.restaurant,
      constraints
    );

    for (const violation of result.violations) {
      violations.push(
        `${item.dishId}:${violation}`
      );
    }
  }

  const budgetResult = validateCartBudget(
    cart.items.map((item) => ({
      price: item.dish.price,
      quantity: item.quantity,
    })),
    profile.budget,
    constraints.budget
  );

  violations.push(...budgetResult.violations);

  const delivery = estimateCartDelivery(
    cart.items.map((item) => ({
      restaurantId: item.dish.restaurant_id,

      restaurant: {
        lat: item.dish.restaurant.lat,
        lng: item.dish.restaurant.lng,
      },

      prepMinutes: item.dish.prep_minutes,
      quantity: item.quantity,
    })),
    destination
  );

  if (
    constraints.maxEtaMinutes !== undefined &&
    !meetsDeliveryDeadline(
      delivery.etaMinutes,
      constraints.maxEtaMinutes
    )
  ) {
    violations.push("ETA_EXCEEDED");
  }

  return {
    version: cart.version,

    constraints,

    destination: {
      ...destination,
      addressId: address?.id ?? null,
    },

    itemCount: cart.items.reduce(
      (sum, item) => sum + item.quantity,
      0
    ),

    items: cart.items.map((item) => ({
      dishId: item.dishId,
      name: item.dish.name,
      restaurantId: item.dish.restaurant_id,
      restaurantName: item.dish.restaurant.name,
      veg_type: item.dish.veg_type,
      allergens: item.dish.allergens,
      spice_level: item.dish.spice_level,
      unitPrice: item.dish.price,
      quantity: item.quantity,
      subtotal: item.dish.price * item.quantity,
    })),

    total: budgetResult.total,

    budget: budgetResult.budget,

    etaMinutes: delivery.etaMinutes,

    deliveries: delivery.deliveries,

    valid: violations.length === 0,

    violations,
  };
}

export async function getCart(userId: string) {
  return database().$transaction(
    async (tx) => buildCart(tx, userId),
    {
      isolationLevel: "RepeatableRead",
    }
  );
}

export async function mutateCart(
  userId: string,
  action: CartAction,
  expectedVersion?: number
) {
  const db = database();

  try {
    return await db.$transaction(
      async (tx) => {
        const cart = await tx.cart.findUnique({
          where: { userId },
        });

        if (!cart) {
          throw new CartError(
            "Cart not found",
            404
          );
        }

        if (expectedVersion !== undefined && cart.version !== expectedVersion) {
          throw new CartError("Cart changed. Review your cart before retrying.");
        }

        const previousConstraints =
          cartConstraintsSchema.parse(
            cart.constraints ?? {}
          );

        let constraints = previousConstraints;

        if (
          action.action === "add" ||
          action.action === "update"
        ) {
          constraints = mergeConstraints(
            previousConstraints,
            action.constraints
          );
        }

        if (action.action === "select_address") {
          constraints = {...previousConstraints, addressId: action.addressId};
        }

        if (action.action === "clear") {
          constraints = {};
        }

        const locked = await tx.cart.updateMany({
          where: {
            userId,
            version: cart.version,
          },
          data: {
            version: { increment: 1 },
            constraints,
          },
        });

        if (locked.count !== 1) {
          throw new CartError(
            "Cart changed. Retry the request."
          );
        }

        if (
          action.action === "add" ||
          action.action === "update"
        ) {
          const dish = await tx.dish.findUnique({
            where: { id: action.dishId },
            select: { id: true },
          });

          if (!dish) {
            throw new CartError(
              "Dish not found",
              404
            );
          }

          const existing =
            await tx.cartItem.findUnique({
              where: {
                userId_dishId: {
                  userId,
                  dishId: action.dishId,
                },
              },
            });

          if (
            action.action === "update" &&
            !existing
          ) {
            throw new CartError(
              "Cart item not found",
              404
            );
          }

          const quantity =
            action.action === "add"
              ? (existing?.quantity ?? 0) +
                action.quantity
              : action.quantity;

          if (quantity > 100) {
            throw new CartError(
              "Maximum quantity is 100",
              400
            );
          }

          await tx.cartItem.upsert({
            where: {
              userId_dishId: {
                userId,
                dishId: action.dishId,
              },
            },

            create: {
              userId,
              dishId: action.dishId,
              quantity,
            },

            update: { quantity },
          });
        }

        if (action.action === "remove") {
          const removed =
            await tx.cartItem.deleteMany({
              where: {
                userId,
                dishId: action.dishId,
              },
            });

          if (removed.count === 0) {
            throw new CartError(
              "Cart item not found",
              404
            );
          }
        }

        if (action.action === "clear") {
          await tx.cartItem.deleteMany({
            where: { userId },
          });
        }

        const result = await buildCart(
          tx,
          userId
        );

        if (
          !result.valid &&
          (
            action.action === "add" ||
            action.action === "update"
          )
        ) {
          throw new CartError(
            "Cart violates user constraints",
            409,
            result.violations
          );
        }

        return result;
      },
      {
        isolationLevel: "Serializable",
      }
    );
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2034"
    ) {
      throw new CartError(
        "Concurrent cart update. Retry the request."
      );
    }

    throw error;
  }
}
