
export const EARTH_RADIUS_KM = 6371;
export const DELIVERY_SPEED_KMH = 25;
export const ROAD_DISTANCE_MULTIPLIER = 1.3;
export const HANDLING_MINUTES = 3;

export interface Coordinates {
  lat: number;
  lng: number;
}

export interface DeliveryEstimate {
  distanceKm: number;
  roadDistanceKm: number;
  preparationMinutes: number;
  travelMinutes: number;
  handlingMinutes: number;
  etaMinutes: number;
}

export interface DeliveryItem {
  restaurantId: string;
  restaurant: Coordinates;
  prepMinutes: number;
  quantity: number;
}

function validateCoordinates(
  coordinates: Coordinates
): void {
  if (
    !Number.isFinite(coordinates.lat) ||
    !Number.isFinite(coordinates.lng) ||
    coordinates.lat < -90 ||
    coordinates.lat > 90 ||
    coordinates.lng < -180 ||
    coordinates.lng > 180
  ) {
    throw new Error("Invalid coordinates");
  }
}

function toRadians(degrees: number): number {
  return degrees * (Math.PI / 180);
}

export function haversineDistance(
  origin: Coordinates,
  destination: Coordinates
): number {
  validateCoordinates(origin);
  validateCoordinates(destination);

  const deltaLat = toRadians(
    destination.lat - origin.lat
  );

  const deltaLng = toRadians(
    destination.lng - origin.lng
  );

  const lat1 = toRadians(origin.lat);
  const lat2 = toRadians(destination.lat);

  const a =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(lat1) *
      Math.cos(lat2) *
      Math.sin(deltaLng / 2) ** 2;

  const bounded = Math.min(1, Math.max(0, a));

  const c = 2 * Math.atan2(
    Math.sqrt(bounded),
    Math.sqrt(1 - bounded)
  );

  return EARTH_RADIUS_KM * c;
}

export function estimateDelivery(
  restaurant: Coordinates,
  destination: Coordinates,
  prepMinutes: number
): DeliveryEstimate {
  if (
    !Number.isSafeInteger(prepMinutes) ||
    prepMinutes < 0
  ) {
    throw new Error("Invalid preparation time");
  }

  const distanceKm = haversineDistance(
    restaurant,
    destination
  );

  const roadDistanceKm =
    distanceKm * ROAD_DISTANCE_MULTIPLIER;

  const travelMinutes = Math.ceil(
    (roadDistanceKm / DELIVERY_SPEED_KMH) * 60
  );

  const etaMinutes =
    prepMinutes +
    travelMinutes +
    HANDLING_MINUTES;

  if (!Number.isSafeInteger(etaMinutes)) {
    throw new Error("Invalid delivery estimate");
  }

  return {
    distanceKm: Number(distanceKm.toFixed(2)),
    roadDistanceKm: Number(
      roadDistanceKm.toFixed(2)
    ),
    preparationMinutes: prepMinutes,
    travelMinutes,
    handlingMinutes: HANDLING_MINUTES,
    etaMinutes,
  };
}

export function estimateCartDelivery(
  items: DeliveryItem[],
  destination: Coordinates
) {
  validateCoordinates(destination);

  const groups = new Map<
    string,
    {
      restaurant: Coordinates;
      prepMinutes: number;
    }
  >();

  for (const item of items) {
    validateCoordinates(item.restaurant);

    if (
      !Number.isSafeInteger(item.quantity) ||
      item.quantity <= 0 ||
      !Number.isSafeInteger(item.prepMinutes) ||
      item.prepMinutes < 0
    ) {
      throw new Error("Invalid delivery item");
    }

    const existing = groups.get(
      item.restaurantId
    );

    if (existing) {
      if (
        existing.restaurant.lat !==
          item.restaurant.lat ||
        existing.restaurant.lng !==
          item.restaurant.lng
      ) {
        throw new Error(
          "Inconsistent restaurant coordinates"
        );
      }

      existing.prepMinutes = Math.max(
        existing.prepMinutes,
        item.prepMinutes
      );
    } else {
      groups.set(item.restaurantId, {
        restaurant: item.restaurant,
        prepMinutes: item.prepMinutes,
      });
    }
  }

  const deliveries = Array.from(
    groups.entries()
  ).map(([restaurantId, group]) => ({
    restaurantId,
    ...estimateDelivery(
      group.restaurant,
      destination,
      group.prepMinutes
    ),
  }));

  const etaMinutes = deliveries.reduce(
    (maximum, delivery) =>
      Math.max(maximum, delivery.etaMinutes),
    0
  );

  return {
    etaMinutes,
    restaurantCount: deliveries.length,
    deliveries,
  };
}

export function meetsDeliveryDeadline(
  etaMinutes: number,
  maxEtaMinutes: number
): boolean {
  if (
    !Number.isFinite(etaMinutes) ||
    etaMinutes < 0 ||
    !Number.isFinite(maxEtaMinutes) ||
    maxEtaMinutes < 0
  ) {
    return false;
  }

  return etaMinutes <= maxEtaMinutes;
}
