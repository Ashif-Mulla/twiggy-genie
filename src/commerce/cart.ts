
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
  foodType: z.enum(["veg", "egg", "nonveg"]).optional(),
  jainOnly: z.boolean().optional(),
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

const storedConstraintsSchema = cartConstraintsSchema.extend({ shopping: z.literal(true).optional() });
export type CartPolicy = "strict" | "shopping" | "manual";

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

export function manualConstraints(previous: CartConstraints): CartConstraints {
  return {
    ...(previous.addressId ? { addressId: previous.addressId } : {}),
    ...(previous.allergens?.length ? { allergens: previous.allergens } : {}),
  };
}

function mergeConstraints(
  previous: CartConstraints,
  incoming: CartConstraints = {}
): CartConstraints {
  if (previous.foodType && incoming.foodType && previous.foodType !== incoming.foodType) {
    throw new CartError("Cart food type conflicts with the new request; clear the cart first.");
  }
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
    ...(previous.jainOnly || incoming.jainOnly ? {jainOnly: true} : {}),
    ...(incoming.foodType ?? previous.foodType ? { foodType: incoming.foodType ?? previous.foodType } : {}),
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

  const stored = storedConstraintsSchema.parse(cart.constraints ?? {});
  const { shopping, ...constraints } = stored;
  // Shopping preferences are voluntary; allergies, city and availability are not.
  const effectiveProfile = shopping ? { ...profile, diet: "nonveg" as const, budget: null } : profile;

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
      effectiveProfile,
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
    effectiveProfile.budget,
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
  expectedVersion?: number,
  policy: CartPolicy = "strict",
  tokenVersion?: number
) {
  const db = database();

  try {
    return await db.$transaction(
      async (tx) => {
        if (tokenVersion !== undefined) {
          const user = await tx.user.findUnique({where:{id:userId},select:{tokenVersion:true}});
          if (!user || user.tokenVersion !== tokenVersion) throw new CartError("Session has changed. Sign in again.",401);
        }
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

        const { shopping: wasShopping, ...previousConstraints } = storedConstraintsSchema.parse(cart.constraints ?? {});
        let shopping = wasShopping;
        let constraints = previousConstraints;

        if (
          action.action === "add" ||
          action.action === "update"
        ) {
          if (policy === "manual") {
            // Explicit human cart actions can change spending, spice, ETA and dietary choices.
            // Never drop an allergy exclusion or the selected delivery address.
            shopping = true;
            constraints = manualConstraints(previousConstraints);
          } else if (policy === "shopping") {
            shopping = true;
            constraints = { ...manualConstraints(previousConstraints), ...action.constraints,
              allergens: normalizeAllergens([...(previousConstraints.allergens ?? []), ...(action.constraints?.allergens ?? [])]) };
          } else {
            shopping = undefined;
            constraints = mergeConstraints(previousConstraints, action.constraints);
          }
        }

        if (action.action === "select_address") {
          constraints = {...previousConstraints, addressId: action.addressId};
        }

        if (action.action === "clear") {
          constraints = {};
          shopping = undefined;
        }

        const locked = await tx.cart.updateMany({
          where: {
            userId,
            version: cart.version,
          },
          data: {
            version: { increment: 1 },
            constraints: { ...constraints, ...(shopping ? { shopping: true } : {}) },
          },
        });

        if (locked.count !== 1) {
          throw new CartError(
            "Cart changed. Retry the request."
          );
        }

        let previousQuantity: number | undefined;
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

          previousQuantity = existing?.quantity;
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
          !(policy === "manual" && action.action === "update" &&
            previousQuantity !== undefined && action.quantity < previousQuantity) &&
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
