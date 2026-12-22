
import { database } from "../db/client";

import {
  validateDish,
  type SafetyProfile,
  type SafetyConstraints,
} from "./safety";

import {
  estimateDelivery,
  meetsDeliveryDeadline,
  type Coordinates,
} from "./eta";

export interface MenuFilters
  extends SafetyConstraints {
  dishName?: string;
  maxEtaMinutes?: number;
}

export async function getRestaurantMenu(
  restaurantId: string,
  profile: SafetyProfile,
  destination: Coordinates,
  filters: MenuFilters = {}
) {
  const restaurant =
    await database().restaurant.findUnique({
      where: {
        id: restaurantId,
      },

      select: {
        id: true,
        name: true,
        city: true,
        cuisine: true,
        rating: true,
        lat: true,
        lng: true,
        is_open: true,
        open_hours: true,

        dishes: {
          select: {
            id: true,
            name: true,
            veg_type: true,
            jain_friendly: true,
            allergens: true,
            price: true,
            spice_level: true,
            prep_minutes: true,
            rating: true,
          },
        },
      },
    });

  if (!restaurant) {
    return {
      success: false as const,
      error: "RESTAURANT_NOT_FOUND",
    };
  }

  if (restaurant.city !== profile.city) {
    return {
      success: false as const,
      error: "CITY_MISMATCH",
    };
  }

  if (!restaurant.is_open) {
    return {
      success: false as const,
      error: "RESTAURANT_CLOSED",
    };
  }

  const dishName = filters.dishName
    ?.trim()
    .toLowerCase();

  const dishes = restaurant.dishes
    .filter((dish) => {
      if (
        dishName &&
        !dish.name.toLowerCase().includes(dishName)
      ) {
        return false;
      }

      return validateDish(
        profile,
        dish,
        restaurant,
        filters
      ).allowed;
    })

    .map((dish) => ({
      ...dish,

      delivery: estimateDelivery(
        {
          lat: restaurant.lat,
          lng: restaurant.lng,
        },
        destination,
        dish.prep_minutes
      ),
    }))

    .filter((dish) => {
      if (filters.maxEtaMinutes === undefined) {
        return true;
      }

      return meetsDeliveryDeadline(
        dish.delivery.etaMinutes,
        filters.maxEtaMinutes
      );
    })

    .sort(
      (a, b) =>
        b.rating - a.rating ||
        a.delivery.etaMinutes -
          b.delivery.etaMinutes ||
        a.price - b.price ||
        a.id.localeCompare(b.id)
    );

  return {
    success: true as const,

    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      rating: restaurant.rating,
      is_open: restaurant.is_open,
      open_hours: restaurant.open_hours,
    },

    totalMenuItems: restaurant.dishes.length,

    matchingDishes: dishes.length,

    dishes,

    message:
      dishes.length === 0
        ? "No dishes match your constraints"
        : "Matching dishes found",
  };
}
