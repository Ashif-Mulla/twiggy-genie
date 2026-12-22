
import {
    randomBytes,
    createHash,
    timingSafeEqual,
  } from "node:crypto";

  export const CONFIRMATION_TOKEN_BYTES = 32;

  export const CONFIRMATION_TTL_MS =
    5 * 60 * 1000;

  export const HIGH_VALUE_THRESHOLD = 2000;

  export const CONFIRMATION_STAGE = {
    INITIAL: 1,
    FINAL: 2,
  } as const;

  export interface ConfirmationState {
    digest: string;
    userId: string;
    cartVersion: number;
    profileRevision: number;
    stage: number;
    expiresAt: Date;
    consumedAt: Date | null;
  }

  export class ConfirmationError extends Error {
    constructor(
      message: string,
      public code: string,
      public status = 409
    ) {
      super(message);
      this.name = "ConfirmationError";
    }
  }

  export function isValidConfirmationToken(
    token: string
  ): boolean {
    return /^[a-f0-9]{64}$/.test(token);
  }

  export function hashConfirmationToken(
    token: string
  ): string {
    if (!isValidConfirmationToken(token)) {
      throw new ConfirmationError(
        "Invalid confirmation token",
        "INVALID_CONFIRMATION",
        400
      );
    }

    return createHash("sha256")
      .update(token, "utf8")
      .digest("hex");
  }

  export function generateConfirmationToken(
    now: Date = new Date()
  ) {
    if (!Number.isFinite(now.getTime())) {
      throw new Error("Invalid confirmation time");
    }

    const token = randomBytes(
      CONFIRMATION_TOKEN_BYTES
    ).toString("hex");

    const digest = hashConfirmationToken(token);

    const expiresAt = new Date(
      now.getTime() + CONFIRMATION_TTL_MS
    );

    return {
      token,
      digest,
      expiresAt,
    };
  }

  export function verifyConfirmationToken(
    token: string,
    storedDigest: string
  ): boolean {
    if (
      !isValidConfirmationToken(token) ||
      !/^[a-f0-9]{64}$/.test(storedDigest)
    ) {
      return false;
    }

    const actualDigest =
      hashConfirmationToken(token);

    return timingSafeEqual(
      Buffer.from(actualDigest, "hex"),
      Buffer.from(storedDigest, "hex")
    );
  }

  export function requiresAdditionalConfirmation(
    total: number
  ): boolean {
    if (
      !Number.isSafeInteger(total) ||
      total < 0
    ) {
      throw new ConfirmationError(
        "Invalid order total",
        "INVALID_ORDER_TOTAL",
        400
      );
    }

    return total > HIGH_VALUE_THRESHOLD;
  }

  export function isConfirmationExpired(
    expiresAt: Date,
    now: Date = new Date()
  ): boolean {
    if (
      !Number.isFinite(expiresAt.getTime()) ||
      !Number.isFinite(now.getTime())
    ) {
      return true;
    }

    return now.getTime() >= expiresAt.getTime();
  }

  export function validateConfirmation(
    confirmation: ConfirmationState,
    context: {
      token: string;
      userId: string;
      cartVersion: number;
      profileRevision: number;
      requiredStage: number;
      now?: Date;
    }
  ): void {
    if (
      confirmation.userId !== context.userId ||
      !verifyConfirmationToken(
        context.token,
        confirmation.digest
      )
    ) {
      throw new ConfirmationError(
        "Confirmation not found",
        "INVALID_CONFIRMATION",
        404
      );
    }

    if (confirmation.consumedAt !== null) {
      throw new ConfirmationError(
        "Confirmation already used",
        "CONFIRMATION_CONSUMED"
      );
    }

    if (
      isConfirmationExpired(
        confirmation.expiresAt,
        context.now
      )
    ) {
      throw new ConfirmationError(
        "Confirmation expired",
        "CONFIRMATION_EXPIRED",
        410
      );
    }

    if (
      confirmation.cartVersion !==
      context.cartVersion
    ) {
      throw new ConfirmationError(
        "Cart changed after confirmation",
        "CART_CHANGED"
      );
    }

    if (
      confirmation.profileRevision !==
      context.profileRevision
    ) {
      throw new ConfirmationError(
        "Profile changed after confirmation",
        "PROFILE_CHANGED"
      );
    }

    if (
      ![1, 2].includes(context.requiredStage) ||
      confirmation.stage !== context.requiredStage
    ) {
      throw new ConfirmationError(
        "Incorrect confirmation stage",
        "INVALID_CONFIRMATION_STAGE"
      );
    }
  }
