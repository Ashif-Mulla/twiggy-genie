
import { database } from "../db/client";

import {
  validateDish,
  type SafetyProfile,
  type FoodType,
} from "./safety";

import {
  estimateDelivery,
  meetsDeliveryDeadline,
  type Coordinates,
} from "./eta";

export interface SearchFilters {
  foodType?: FoodType;
  jainOnly?: boolean;
  query?: string;
  cuisine?: string;
  restaurantName?: string;
  dishName?: string;
  budget?: number;
  minSpiceLevel?: number;
  maxEtaMinutes?: number;
  minRating?: number;
  allergens?: string[];
  limit?: number;
}

export async function searchRestaurants(
  profile: SafetyProfile,
  destination: Coordinates,
  filters: SearchFilters = {}
) {
  const db = database();

  const restaurants = await db.restaurant.findMany({
    where: {
      city: profile.city,
      is_open: true,

      ...(filters.cuisine
        ? {
            cuisine: {
              contains: filters.cuisine,
              mode: "insensitive" as const,
            },
          }
        : {}),

      ...(filters.restaurantName
        ? {
            name: {
              contains: filters.restaurantName,
              mode: "insensitive" as const,
            },
          }
        : {}),

      ...(filters.minRating !== undefined
        ? {
            rating: {
              gte: filters.minRating,
            },
          }
        : {}),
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

  const query = filters.query
    ?.trim()
    .toLowerCase();

  const dishName = filters.dishName
    ?.trim()
    .toLowerCase();

  const results = restaurants.flatMap(
    (restaurant) => {
      const matchingDishes = restaurant.dishes
        .filter((dish) => {
          if (
            dishName &&
            !dish.name.toLowerCase()
              .includes(dishName)
          ) {
            return false;
          }

          if (query) {
            const searchableText = [
              restaurant.name,
              restaurant.cuisine,
              dish.name,
            ].join(" ").toLowerCase();

            if (!searchableText.includes(query)) {
              return false;
            }
          }

          return validateDish(
            profile,
            dish,
            restaurant,
            {
              foodType: filters.foodType,
              jainOnly: filters.jainOnly,
              budget: filters.budget,
              minSpiceLevel: filters.minSpiceLevel,
              allergens: filters.allergens,
            }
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
          if (
            filters.maxEtaMinutes === undefined
          ) {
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

      if (matchingDishes.length === 0) {
        return [];
      }

      return [
        {
          id: restaurant.id,
          name: restaurant.name,
          city: restaurant.city,
          cuisine: restaurant.cuisine,
          rating: restaurant.rating,
          is_open: restaurant.is_open,

          matchingDishCount:
            matchingDishes.length,

          minimumPrice: Math.min(
            ...matchingDishes.map(
              (dish) => dish.price
            )
          ),

          minimumEtaMinutes: Math.min(
            ...matchingDishes.map(
              (dish) => dish.delivery.etaMinutes
            )
          ),

          dishes: matchingDishes,
        },
      ];
    }
  );

  results.sort(
    (a, b) =>
      b.rating - a.rating ||
      a.minimumEtaMinutes -
        b.minimumEtaMinutes ||
      a.minimumPrice - b.minimumPrice ||
      a.id.localeCompare(b.id)
  );

  return {
    totalRestaurants: results.length,

    totalMatchingDishes: results.reduce(
      (total, restaurant) =>
        total + restaurant.matchingDishCount,
      0
    ),

    restaurants: results.slice(
      0,
      filters.limit ?? 10
    ),
  };
}
