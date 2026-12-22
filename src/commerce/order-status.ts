
export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export interface OrderTiming {
  placedAt: Date;
  dispatchAt: Date;
  etaAt: Date;
  cancelledAt: Date | null;
}

export interface StatusEvent {
  status: OrderStatus;
  at: Date;
}

export const ACCEPTANCE_DELAY_MS = 30_000;

export const PREPARATION_DELAY_MS = 60_000;

export function buildOrderTimeline(
  order: OrderTiming
): StatusEvent[] {
  const placed = order.placedAt.getTime();

  const dispatch = order.dispatchAt.getTime();

  const eta = order.etaAt.getTime();

  if (
    ![placed, dispatch, eta].every(
      Number.isFinite
    ) ||
    dispatch < placed ||
    eta < dispatch
  ) {
    throw new Error("Invalid order timestamps");
  }

  const preparationDuration =
    dispatch - placed;

  const acceptedAt = new Date(
    placed +
      Math.min(
        ACCEPTANCE_DELAY_MS,
        Math.floor(preparationDuration / 3)
      )
  );

  const preparingAt = new Date(
    placed +
      Math.min(
        PREPARATION_DELAY_MS,
        Math.floor(
          preparationDuration * 2 / 3
        )
      )
  );

  const timeline: StatusEvent[] = [
    {
      status: "PLACED",
      at: order.placedAt,
    },
    {
      status: "ACCEPTED",
      at: acceptedAt,
    },
    {
      status: "PREPARING",
      at: preparingAt,
    },
    {
      status: "OUT_FOR_DELIVERY",
      at: order.dispatchAt,
    },
    {
      status: "DELIVERED",
      at: order.etaAt,
    },
  ];

  if (order.cancelledAt !== null) {
    const cancelled =
      order.cancelledAt.getTime();

    if (
      !Number.isFinite(cancelled) ||
      cancelled < placed ||
      cancelled >= dispatch
    ) {
      throw new Error(
        "Invalid cancellation timestamp"
      );
    }

    const completed = timeline.filter(
      (event) =>
        event.status === "PLACED" ||
        event.at.getTime() < cancelled
    );

    completed.push({
      status: "CANCELLED",
      at: order.cancelledAt,
    });

    return completed;
  }

  return timeline;
}

export function getOrderStatus(
  order: OrderTiming,
  now: Date = new Date()
) {
  const currentTime = now.getTime();

  if (
    !Number.isFinite(currentTime) ||
    currentTime < order.placedAt.getTime()
  ) {
    throw new Error(
      "Invalid tracking timestamp"
    );
  }

  const timeline =
    buildOrderTimeline(order);

  const history = timeline.filter(
    (event) =>
      event.at.getTime() <= currentTime
  );

  const currentEvent =
    history[history.length - 1];

  const status = currentEvent.status;

  const terminal =
    status === "DELIVERED" ||
    status === "CANCELLED";

  const remainingMinutes = terminal
    ? 0
    : Math.max(
        0,
        Math.ceil(
          (
            order.etaAt.getTime() -
            currentTime
          ) / 60_000
        )
      );

  const nextEvent = terminal
    ? null
    : timeline.find(
        (event) =>
          event.at.getTime() > currentTime
      ) ?? null;

  return {
    status,

    statusUpdatedAt: currentEvent.at,

    history,

    nextEvent,

    remainingMinutes,

    isTerminal: terminal,

    canCancel:
      order.cancelledAt === null &&
      currentTime <
        order.dispatchAt.getTime(),
  };
}
