
import {
    describe,
    it,
    expect,
  } from "vitest";

  import {
    snapshotsMatch,
    assertSnapshotUnchanged,
    type OrderSnapshot,
  } from "../src/commerce/order-snapshot";

  function createSnapshot(): OrderSnapshot {
    return {
      cartVersion: 1,
      profileRevision: 0,

      items: [
        {
          dishId: "D2118",
          name: "Masala Dosa (Large)",
          restaurantId: "R085",
          restaurantName: "Sweet Corner 85",
          quantity: 1,
          unitPrice: 272,
          subtotal: 272,
        },
      ],

      total: 272,
      currency: "INR",

      destination: {
        addressId:
          "11111111-1111-4111-8111-111111111111",
        lat: 12.9716,
        lng: 77.5946,
      },

      etaMinutes: 23,

      constraints: {
        budget: 300,
        minSpiceLevel: 2,
        maxEtaMinutes: 30,
        allergens: ["peanut"],
      },

      profile: {
        diet: "veg",
        city: "Bengaluru",
        allergens: ["peanut"],
        budget: 300,
      },

      requiresAdditionalConfirmation: false,
    };
  }

  describe("Order snapshot validation", () => {
    it("accepts identical snapshots", () => {
      expect(
        snapshotsMatch(
          createSnapshot(),
          createSnapshot()
        )
      ).toBe(true);
    });

    it("accepts JSON round-trip snapshots", () => {
      const snapshot = createSnapshot();

      const persisted = JSON.parse(
        JSON.stringify(snapshot)
      );

      expect(
        snapshotsMatch(persisted, snapshot)
      ).toBe(true);
    });

    it("rejects a changed cart version", () => {
      const original = createSnapshot();
      const current = createSnapshot();

      current.cartVersion = 2;

      expect(
        snapshotsMatch(original, current)
      ).toBe(false);
    });

    it("rejects a changed profile revision", () => {
      const original = createSnapshot();
      const current = createSnapshot();

      current.profileRevision = 1;

      expect(
        snapshotsMatch(original, current)
      ).toBe(false);
    });

    it("rejects a changed price", () => {
      const original = createSnapshot();
      const current = createSnapshot();

      current.items[0].unitPrice = 290;
      current.items[0].subtotal = 290;
      current.total = 290;

      expect(
        snapshotsMatch(original, current)
      ).toBe(false);
    });

    it("rejects a changed quantity", () => {
      const original = createSnapshot();
      const current = createSnapshot();

      current.items[0].quantity = 2;

      expect(
        snapshotsMatch(original, current)
      ).toBe(false);
    });

    it("rejects a changed delivery address", () => {
      const original = createSnapshot();
      const current = createSnapshot();

      current.destination.lat = 13.0;

      expect(
        snapshotsMatch(original, current)
      ).toBe(false);
    });

    it("rejects a changed delivery estimate", () => {
      const original = createSnapshot();
      const current = createSnapshot();

      current.etaMinutes = 35;

      expect(
        snapshotsMatch(original, current)
      ).toBe(false);
    });

    it("rejects changed dietary preferences", () => {
      const original = createSnapshot();
      const current = createSnapshot();

      current.profile.diet = "jain";

      expect(
        snapshotsMatch(original, current)
      ).toBe(false);
    });

    it("rejects changed allergen preferences", () => {
      const original = createSnapshot();
      const current = createSnapshot();

      current.profile.allergens.push("milk");

      expect(
        snapshotsMatch(original, current)
      ).toBe(false);
    });

    it("rejects changed budget constraints", () => {
      const original = createSnapshot();
      const current = createSnapshot();

      current.constraints.budget = 200;

      expect(
        snapshotsMatch(original, current)
      ).toBe(false);
    });

    it("rejects changed order total", () => {
      const original = createSnapshot();
      const current = createSnapshot();

      current.total = 500;

      expect(
        snapshotsMatch(original, current)
      ).toBe(false);
    });

    it("rejects removed cart items", () => {
      const original = createSnapshot();
      const current = createSnapshot();

      current.items = [];

      expect(
        snapshotsMatch(original, current)
      ).toBe(false);
    });

    it("rejects null snapshots", () => {
      expect(
        snapshotsMatch(null, createSnapshot())
      ).toBe(false);
    });

    it("rejects malformed snapshots", () => {
      expect(
        snapshotsMatch(
          "invalid",
          createSnapshot()
        )
      ).toBe(false);
    });

    it("rejects array snapshots", () => {
      expect(
        snapshotsMatch([], [])
      ).toBe(false);
    });

    it("accepts unchanged order details", () => {
      expect(() =>
        assertSnapshotUnchanged(
          createSnapshot(),
          createSnapshot()
        )
      ).not.toThrow();
    });

    it("throws when order details change", () => {
      const original = createSnapshot();
      const current = createSnapshot();

      current.total = 999;

      expect(() =>
        assertSnapshotUnchanged(
          original,
          current
        )
      ).toThrow(
        "Order details changed. Request a new preview."
      );
    });
  });
