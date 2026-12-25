
import { z } from "zod";

import {
    cartConstraintsSchema,
  } from "../commerce/cart";
export const safetyFilterFields = {
  foodType: z.enum(["veg", "egg", "nonveg"]).optional(),
  jainOnly: z.boolean().optional(),
  budget: z.number()
    .int()
    .positive()
    .max(100000)
    .optional(),

  minSpiceLevel: z.number()
    .int()
    .min(0)
    .max(5)
    .optional(),

  maxEtaMinutes: z.number()
    .int()
    .positive()
    .max(1440)
    .optional(),

  allergens: z.array(
    z.string().trim().min(1).max(50)
  ).max(30).optional(),

  addressId: z.string()
    .uuid()
    .optional(),
};

// Restaurant search input

export const searchRestaurantsInput = z.object({
  ...safetyFilterFields,

  query: z.string()
    .trim().min(1).max(200).optional(),

  cuisine: z.string()
    .trim().min(1).max(100).optional(),

  restaurantName: z.string()
    .trim().min(1).max(200).optional(),

  dishName: z.string()
    .trim().min(1).max(200).optional(),

  minRating: z.number()
    .min(0).max(5).optional(),

  limit: z.number()
    .int().min(1).max(50).default(10),
}).strict();

// Restaurant menu input

export const getMenuInput = z.object({
  ...safetyFilterFields,

  restaurantId: z.string()
    .trim().min(1).max(100),

  dishName: z.string()
    .trim().min(1).max(200).optional(),
}).strict();

// Delivery estimate

export const deliveryOutput = z.object({
  etaMinutes: z.number().nonnegative(),
});

// Dish output

export const dishOutput = z.object({
  id: z.string(),

  name: z.string(),

  veg_type: z.enum([
    "veg",
    "egg",
    "nonveg",
  ]),

  jain_friendly: z.boolean(),

  allergens: z.array(z.string()),

  price: z.number().nonnegative(),

  spice_level: z.number().int(),

  prep_minutes: z.number().nonnegative(),

  rating: z.number(),

  delivery: deliveryOutput,
});

// Restaurant output

export const restaurantOutput = z.object({
  id: z.string(),

  name: z.string(),

  city: z.string(),

  cuisine: z.string(),

  rating: z.number(),

  is_open: z.boolean(),
});

// Search result output

export const searchRestaurantsOutput = z.object({
  success: z.literal(true),

  totalRestaurants: z.number().int(),

  totalMatchingDishes: z.number().int(),

  restaurants: z.array(
    restaurantOutput.extend({
      matchingDishCount: z.number().int(),

      minimumPrice: z.number(),

      minimumEtaMinutes: z.number(),

      dishes: z.array(dishOutput),
    })
  ),

  message: z.string(),
});

// Menu result output

export const getMenuOutput = z.object({
  success: z.literal(true),

  restaurant: restaurantOutput.extend({
    open_hours: z.string(),
  }),

  totalMenuItems: z.number().int(),

  matchingDishes: z.number().int(),

  dishes: z.array(dishOutput),

  message: z.string(),
});

// TOOL 3: Add to cart input

export const addToCartInput = z.object({
    mode: z.enum(["add", "set", "remove", "clear"]).default("add"),
    dishId: z.string()
      .trim()
      .min(1)
      .max(100).optional(),

    expectedVersion: z.number().int().nonnegative().optional(),

    quantity: z.number()
      .int()
      .min(0)
      .max(100)
      .default(1),

    constraints: cartConstraintsSchema.optional(),
  }).strict();

  // TOOL 4: View cart input

  export const viewCartInput = z.object({}).strict();

  // Cart item output

  export const cartItemOutput = z.object({
    dishId: z.string(),

    name: z.string(),

    restaurantId: z.string(),

    restaurantName: z.string(),

    veg_type: z.enum([
      "veg",
      "egg",
      "nonveg",
    ]),

    allergens: z.array(z.string()),

    spice_level: z.number().int(),

    unitPrice: z.number().nonnegative(),

    quantity: z.number().int().positive(),

    subtotal: z.number().nonnegative(),
  });

  // Cart output

  export const cartOutput = z.object({
    version: z.number().int().nonnegative(),

    constraints: cartConstraintsSchema,

    destination: z.object({
      lat: z.number(),

      lng: z.number(),

      addressId: z.string().nullable(),
    }),

    itemCount: z.number().int().nonnegative(),

    items: z.array(cartItemOutput),

    total: z.number().nonnegative(),

    budget: z.number().nullable(),

    etaMinutes: z.number().nonnegative(),

    valid: z.boolean(),

    violations: z.array(z.string()),
  });

  // Shared cart tool response

  export const cartToolOutput = z.object({
    success: z.literal(true),

    cart: cartOutput,

    message: z.string(),
  });


// TOOL 5: Preview order

export const previewOrderInput =
  z.object({}).strict();

export const confirmationIdSchema =
  z.string().regex(/^[a-f0-9]{64}$/);

export const orderSnapshotItemOutput = z.object({
  dishId: z.string(),

  name: z.string(),

  restaurantId: z.string(),

  restaurantName: z.string(),

  quantity: z.number().int().positive(),

  unitPrice: z.number().nonnegative(),

  subtotal: z.number().nonnegative(),
});

export const orderSnapshotOutput = z.object({
  cartVersion: z.number().int().nonnegative(),

  profileRevision: z.number().int().nonnegative(),

  items: z.array(orderSnapshotItemOutput),

  total: z.number().positive(),

  currency: z.literal("INR"),

  destination: z.object({
    lat: z.number(),

    lng: z.number(),

    addressId: z.string(),
  }),

  etaMinutes: z.number().nonnegative(),

  constraints: cartConstraintsSchema,

  profile: z.object({
    diet: z.enum([
      "veg",
      "jain",
      "eggetarian",
      "nonveg",
    ]),

    city: z.string(),

    allergens: z.array(z.string()),

    budget: z.number().nullable(),
  }),

  requiresAdditionalConfirmation: z.boolean(),
});

export const previewOrderOutput = z.object({
  success: z.literal(true),

  confirmationId: confirmationIdSchema,

  expiresAt: z.string().datetime(),

  stage: z.literal(1),

  requiresAdditionalConfirmation: z.boolean(),

  requiresUserConsent: z.literal(true),

  orderPlaced: z.literal(false),

  preview: orderSnapshotOutput,

  message: z.string(),
});


export const placeOrderInput = z.object({
    confirmationId: confirmationIdSchema,

    approved: z.literal(true),

    action: z.enum([
      "confirm_high_value",
      "place",
    ]).default("place"),
  }).strict();

  export const placedOrderItemOutput = z.object({
    dishId: z.string(),

    name: z.string(),

    unitPrice: z.number().nonnegative(),

    quantity: z.number().int().positive(),
  });

  export const placeOrderOutput = z.object({
    success: z.literal(true),

    orderPlaced: z.boolean(),

    requiresUserConsent: z.boolean(),

    requiresAdditionalConfirmation: z.boolean(),

    confirmationId: confirmationIdSchema.optional(),

    expiresAt: z.string().datetime().optional(),

    stage: z.literal(2).optional(),

    preview: orderSnapshotOutput.optional(),

    orderId: z.string().uuid().optional(),

    status: z.literal("PLACED").optional(),

    total: z.number().positive().optional(),

    currency: z.literal("INR").optional(),

    items: z.array(placedOrderItemOutput).optional(),

    destination: z.object({
      lat: z.number(),

      lng: z.number(),

      addressId: z.string(),
    }).optional(),

    placedAt: z.string().datetime().optional(),

    dispatchAt: z.string().datetime().optional(),

    etaAt: z.string().datetime().optional(),

    etaMinutes: z.number().nonnegative().optional(),

    cartCleared: z.boolean().optional(),

    message: z.string(),
  });


  export const orderStatusOutput = z.enum([
    "PLACED",
    "ACCEPTED",
    "PREPARING",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
    "CANCELLED",
  ]);

  export const orderStatusEventOutput = z.object({
    status: orderStatusOutput,

    at: z.string().datetime(),
  });

  // TOOL 7: Track order

  export const trackOrderInput = z.object({
    orderId: z.string().uuid(),
  }).strict();

  export const trackOrderOutput = z.object({
    success: z.literal(true),

    orderId: z.string().uuid(),

    status: orderStatusOutput,

    statusUpdatedAt: z.string().datetime(),

    total: z.number().nonnegative(),

    currency: z.literal("INR"),

    items: z.array(placedOrderItemOutput),

    destination: z.object({
      lat: z.number(),

      lng: z.number(),

      addressId: z.string(),
    }),

    placedAt: z.string().datetime(),

    dispatchAt: z.string().datetime(),

    etaAt: z.string().datetime(),

    cancelledAt: z.string().datetime().nullable(),

    remainingMinutes: z.number().nonnegative(),

    canCancel: z.boolean(),

    isTerminal: z.boolean(),

    history: z.array(orderStatusEventOutput),

    nextEvent: orderStatusEventOutput.nullable(),
  });

  // TOOL 8: Cancel order

  export const cancelOrderInput = z.object({
    orderId: z.string().uuid(),
  }).strict();

  export const cancelOrderOutput = z.object({
    success: z.literal(true),

    orderId: z.string().uuid(),

    status: z.literal("CANCELLED"),

    cancelledAt: z.string().datetime(),

    total: z.number().nonnegative(),

    currency: z.literal("INR"),

    canCancel: z.literal(false),

    isTerminal: z.literal(true),

    remainingMinutes: z.literal(0),

    history: z.array(orderStatusEventOutput),

    message: z.string(),
  });
