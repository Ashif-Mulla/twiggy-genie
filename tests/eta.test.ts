
import { describe, it, expect } from "vitest";

import {
  haversineDistance,
  estimateDelivery,
  estimateCartDelivery,
  meetsDeliveryDeadline,
} from "../src/commerce/eta";

const destination = {
  lat: 12.9716,
  lng: 77.5946,
};

const restaurant = {
  lat: 12.9352,
  lng: 77.6245,
};

const nearbyRestaurant = {
  lat: 12.9750,
  lng: 77.6000,
};

describe("Delivery ETA engine", () => {
  it("returns zero distance for identical coordinates", () => {
    expect(
      haversineDistance(destination, destination)
    ).toBe(0);
  });

  it("calculates a known geographic distance", () => {
    const distance = haversineDistance(
      { lat: 0, lng: 0 },
      { lat: 0, lng: 1 }
    );

    expect(distance).toBeCloseTo(111.195, 2);
  });

  it("calculates distance symmetrically", () => {
    expect(
      haversineDistance(restaurant, destination)
    ).toBeCloseTo(
      haversineDistance(destination, restaurant),
      8
    );
  });

  it("rejects invalid latitude", () => {
    expect(() =>
      haversineDistance(
        { lat: 100, lng: 77 },
        destination
      )
    ).toThrow("Invalid coordinates");
  });

  it("rejects invalid longitude", () => {
    expect(() =>
      haversineDistance(
        { lat: 12, lng: 200 },
        destination
      )
    ).toThrow("Invalid coordinates");
  });

  it("rejects non-finite coordinates", () => {
    expect(() =>
      haversineDistance(
        { lat: NaN, lng: 77 },
        destination
      )
    ).toThrow("Invalid coordinates");
  });

  it("includes preparation and handling time", () => {
    const result = estimateDelivery(
      destination,
      destination,
      15
    );

    expect(result.travelMinutes).toBe(0);
    expect(result.etaMinutes).toBe(18);
  });

  it("calculates the complete delivery ETA", () => {
    const result = estimateDelivery(
      restaurant,
      destination,
      15
    );

    expect(result.etaMinutes).toBe(
      15 + result.travelMinutes + 3
    );

    expect(result.distanceKm).toBeGreaterThan(0);
    expect(result.roadDistanceKm)
      .toBeGreaterThan(result.distanceKm);
  });

  it("rejects negative preparation time", () => {
    expect(() =>
      estimateDelivery(
        restaurant,
        destination,
        -5
      )
    ).toThrow("Invalid preparation time");
  });

  it("accepts an ETA exactly at the deadline", () => {
    expect(
      meetsDeliveryDeadline(30, 30)
    ).toBe(true);
  });

  it("rejects an ETA exceeding the deadline", () => {
    expect(
      meetsDeliveryDeadline(31, 30)
    ).toBe(false);
  });

  it("rejects invalid delivery deadlines", () => {
    expect(
      meetsDeliveryDeadline(20, -1)
    ).toBe(false);
  });

  it("returns zero ETA for an empty cart", () => {
    const result = estimateCartDelivery(
      [],
      destination
    );

    expect(result.etaMinutes).toBe(0);
    expect(result.restaurantCount).toBe(0);
  });

  it("uses maximum preparation time for one restaurant", () => {
    const result = estimateCartDelivery(
      [
        {
          restaurantId: "r1",
          restaurant,
          prepMinutes: 10,
          quantity: 1,
        },
        {
          restaurantId: "r1",
          restaurant,
          prepMinutes: 20,
          quantity: 2,
        },
      ],
      destination
    );

    expect(result.restaurantCount).toBe(1);

    expect(
      result.deliveries[0].preparationMinutes
    ).toBe(20);

    expect(result.etaMinutes).toBe(
      estimateDelivery(
        restaurant,
        destination,
        20
      ).etaMinutes
    );
  });

  it("supports multiple restaurant deliveries", () => {
    const result = estimateCartDelivery(
      [
        {
          restaurantId: "r1",
          restaurant,
          prepMinutes: 20,
          quantity: 1,
        },
        {
          restaurantId: "r2",
          restaurant: nearbyRestaurant,
          prepMinutes: 10,
          quantity: 1,
        },
      ],
      destination
    );

    expect(result.restaurantCount).toBe(2);

    expect(result.etaMinutes).toBe(
      Math.max(
        ...result.deliveries.map(
          (delivery) => delivery.etaMinutes
        )
      )
    );
  });

  it("rejects invalid cart quantities", () => {
    expect(() =>
      estimateCartDelivery(
        [
          {
            restaurantId: "r1",
            restaurant,
            prepMinutes: 15,
            quantity: -1,
          },
        ],
        destination
      )
    ).toThrow("Invalid delivery item");
  });
});
