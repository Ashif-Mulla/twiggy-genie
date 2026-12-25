import { database } from "../db/client";

/**
 * Successful credential verification starts an empty shopping session.
 * Scope all changes to the authenticated account; retain profile, addresses,
 * chat history and completed orders. Revocation and cart reset are atomic.
 */
export async function startFreshShoppingSession(userId: string): Promise<number> {
  const db = database();
  return db.$transaction(async tx => {
    const updated = await tx.user.update({
      where: { id: userId },
      data: { tokenVersion: { increment: 1 } },
      select: { tokenVersion: true },
    });
    await tx.cart.upsert({
      where: { userId },
      create: { userId },
      update: { version: { increment: 1 }, constraints: {} },
    });
    await tx.cartItem.deleteMany({ where: { userId } });
    await tx.orderConfirmation.updateMany({
      where: { userId, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    return updated.tokenVersion;
  }, { isolationLevel: "Serializable" });
}
