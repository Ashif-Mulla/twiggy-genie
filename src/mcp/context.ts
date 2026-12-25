
import { database } from "../db/client";

import {
  CITY_COORDINATES,
  isSupportedCity,
} from "../commerce/cities";

export class McpToolError extends Error {
  constructor(
    message: string,
    public code: string
  ) {
    super(message);
    this.name = "McpToolError";
  }
}

export async function getCommerceContext(
  userId: string,
  addressId?: string, shopping = false
) {
  const db = database();

  const profile =
    await db.userProfile.findUnique({
      where: {
        userId,
      },
    });

  if (!profile) {
    throw new McpToolError(
      "Complete your user profile first.",
      "PROFILE_NOT_FOUND"
    );
  }

  if (!isSupportedCity(profile.city)) {
    throw new McpToolError(
      "Your city is not supported.",
      "UNSUPPORTED_CITY"
    );
  }

  const cart = await db.cart.findUnique({where: {userId}, select: {constraints: true}});
  const saved = cart?.constraints;
  const selected = saved && typeof saved === "object" && !Array.isArray(saved) && typeof saved.addressId === "string" ? saved.addressId : undefined;
  addressId = addressId ?? selected;
  const address = addressId
    ? await db.address.findFirst({
        where: {
          id: addressId,
          userId,
        },
      })
    : await db.address.findFirst({
        where: {
          userId,
        },
        orderBy: {
          id: "asc",
        },
      });

  if (addressId && !address) {
    throw new McpToolError(
      "Delivery address not found.",
      "ADDRESS_NOT_FOUND"
    );
  }

  const destination = address
    ? {
        lat: address.lat,
        lng: address.lng,
      }
    : CITY_COORDINATES[profile.city];

  return {
    profile: {
      diet: shopping ? "nonveg" as const : profile.diet,
      city: profile.city,
      allergens: profile.allergens,
      budget: shopping ? null : profile.budget,
    },

    destination,

    addressId: address?.id ?? null,
  };
}
