import "dotenv/config";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { database } from "../src/db/client";
import { tryAcquireSlot, extendCooldown } from "../src/genie/quota";
const key = `gemini-test:${randomUUID()}`;
const db = database();
try {
  const results = await Promise.all(Array.from({length: 8}, () => tryAcquireSlot(key)));
  assert.equal(results.filter(Boolean).length, 1);
  console.log("PASS: concurrent acquisition admits one request");
  await extendCooldown(key, 120000);
  await extendCooldown(key, 60000);
  const row = await db.rateLimit.findUniqueOrThrow({where: {key}});
  assert.ok(row.expiresAt.getTime() - Date.now() > 60000);
  assert.equal(await tryAcquireSlot(key), false);
  console.log("PASS: shared cooldown cannot be shortened");
  await db.rateLimit.update({where: {key}, data: {expiresAt: new Date(0)}});
  assert.equal(await tryAcquireSlot(key), true);
  console.log("PASS: expired slot can be acquired");
} finally {
  await db.rateLimit.deleteMany({where: {key}});
  await db.$disconnect();
}
