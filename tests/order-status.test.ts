
import {
    describe,
    it,
    expect,
  } from "vitest";

  import {
    buildOrderTimeline,
    getOrderStatus,
    type OrderTiming,
  } from "../src/commerce/order-status";

  const placedAt = new Date(
    "2026-12-22T10:00:00.000Z"
  );

  function after(seconds: number) {
    return new Date(
      placedAt.getTime() +
        seconds * 1000
    );
  }

  function createOrder(): OrderTiming {
    return {
      placedAt,

      dispatchAt: after(720),

      etaAt: after(1380),

      cancelledAt: null,
    };
  }

  describe("Order status simulator", () => {
    it("starts with PLACED", () => {
      expect(
        getOrderStatus(
          createOrder(),
          after(0)
        ).status
      ).toBe("PLACED");
    });

    it("remains placed before acceptance", () => {
      expect(
        getOrderStatus(
          createOrder(),
          after(29)
        ).status
      ).toBe("PLACED");
    });

    it("accepts after 30 seconds", () => {
      expect(
        getOrderStatus(
          createOrder(),
          after(30)
        ).status
      ).toBe("ACCEPTED");
    });

    it("starts preparing after 60 seconds", () => {
      expect(
        getOrderStatus(
          createOrder(),
          after(60)
        ).status
      ).toBe("PREPARING");
    });

    it("remains preparing before dispatch", () => {
      expect(
        getOrderStatus(
          createOrder(),
          after(719)
        ).status
      ).toBe("PREPARING");
    });

    it("dispatches at the stored timestamp", () => {
      expect(
        getOrderStatus(
          createOrder(),
          after(720)
        ).status
      ).toBe("OUT_FOR_DELIVERY");
    });

    it("remains in transit before ETA", () => {
      expect(
        getOrderStatus(
          createOrder(),
          after(1379)
        ).status
      ).toBe("OUT_FOR_DELIVERY");
    });

    it("delivers at the stored ETA", () => {
      expect(
        getOrderStatus(
          createOrder(),
          after(1380)
        ).status
      ).toBe("DELIVERED");
    });

    it("remains delivered permanently", () => {
      expect(
        getOrderStatus(
          createOrder(),
          after(100000)
        ).status
      ).toBe("DELIVERED");
    });

    it("returns the complete delivered history", () => {
      const result = getOrderStatus(
        createOrder(),
        after(1380)
      );

      expect(
        result.history.map(
          (event) => event.status
        )
      ).toEqual([
        "PLACED",
        "ACCEPTED",
        "PREPARING",
        "OUT_FOR_DELIVERY",
        "DELIVERED",
      ]);
    });

    it("does not include future events in history", () => {
      const result = getOrderStatus(
        createOrder(),
        after(30)
      );

      expect(result.history).toHaveLength(2);
    });

    it("calculates remaining delivery minutes", () => {
      expect(
        getOrderStatus(
          createOrder(),
          after(600)
        ).remainingMinutes
      ).toBe(13);
    });

    it("returns zero remaining minutes when delivered", () => {
      expect(
        getOrderStatus(
          createOrder(),
          after(1380)
        ).remainingMinutes
      ).toBe(0);
    });

    it("allows cancellation before dispatch", () => {
      expect(
        getOrderStatus(
          createOrder(),
          after(719)
        ).canCancel
      ).toBe(true);
    });

    it("rejects cancellation at dispatch", () => {
      expect(
        getOrderStatus(
          createOrder(),
          after(720)
        ).canCancel
      ).toBe(false);
    });

    it("returns cancelled status", () => {
      const order = {
        ...createOrder(),
        cancelledAt: after(90),
      };

      expect(
        getOrderStatus(
          order,
          after(100)
        ).status
      ).toBe("CANCELLED");
    });

    it("never delivers a cancelled order", () => {
      const order = {
        ...createOrder(),
        cancelledAt: after(90),
      };

      expect(
        getOrderStatus(
          order,
          after(10000)
        ).status
      ).toBe("CANCELLED");
    });

    it("does not include dispatch after cancellation", () => {
      const order = {
        ...createOrder(),
        cancelledAt: after(90),
      };

      const result = getOrderStatus(
        order,
        after(10000)
      );

      expect(
        result.history.map(
          (event) => event.status
        )
      ).toEqual([
        "PLACED",
        "ACCEPTED",
        "PREPARING",
        "CANCELLED",
      ]);
    });

    it("returns the next expected event", () => {
      const result = getOrderStatus(
        createOrder(),
        after(0)
      );

      expect(
        result.nextEvent?.status
      ).toBe("ACCEPTED");
    });

    it("returns no next event after delivery", () => {
      const result = getOrderStatus(
        createOrder(),
        after(1380)
      );

      expect(result.nextEvent).toBeNull();
      expect(result.isTerminal).toBe(true);
    });

    it("rejects invalid dispatch timestamps", () => {
      expect(() =>
        buildOrderTimeline({
          ...createOrder(),
          dispatchAt: after(-1),
        })
      ).toThrow("Invalid order timestamps");
    });

    it("rejects ETA before dispatch", () => {
      expect(() =>
        buildOrderTimeline({
          ...createOrder(),
          etaAt: after(100),
        })
      ).toThrow("Invalid order timestamps");
    });

    it("rejects cancellation after dispatch", () => {
      expect(() =>
        buildOrderTimeline({
          ...createOrder(),
          cancelledAt: after(800),
        })
      ).toThrow(
        "Invalid cancellation timestamp"
      );
    });

    it("supports short preparation durations", () => {
      const order = {
        ...createOrder(),
        dispatchAt: after(15),
      };

      const timeline =
        buildOrderTimeline(order);

      expect(timeline[1].at).toEqual(
        after(5)
      );

      expect(timeline[2].at).toEqual(
        after(10)
      );
    });

    it("produces deterministic tracking results", () => {
      const first = getOrderStatus(
        createOrder(),
        after(100)
      );

      const second = getOrderStatus(
        createOrder(),
        after(100)
      );

      expect(first).toEqual(second);
    });
  });
