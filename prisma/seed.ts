import "dotenv/config";
import { isDeepStrictEqual } from "node:util";
import { database } from "../src/db/client";
import { load } from "../scripts/catalogue";
async function seed() {
  const { restaurants, dishes } = load();
  const db = database();
  try {
    const result = await db.$transaction(
      async (tx) => {
        const r = await tx.restaurant.createMany({
          data: restaurants,
          skipDuplicates: true,
        });
        const d = await tx.dish.createMany({
          data: dishes,
          skipDuplicates: true,
        });
        const rows = await tx.restaurant.findMany({ orderBy: { id: "asc" } });
        const menu = await tx.dish.findMany({ orderBy: { id: "asc" } });
        if (
          !isDeepStrictEqual(rows, restaurants) ||
          !isDeepStrictEqual(menu, dishes)
        )
          throw Error("Catalogue mismatch");
        return {
          restaurantsInserted: r.count,
          dishesInserted: d.count,
          verified: rows.length + menu.length,
        };
      },
      { timeout: 60000 },
    );
    console.log(result);
  } finally {
    await db.$disconnect();
  }
}
seed().catch((error) => {
  console.error(
    "Seed failed. Check source hashes, migration, connection and existing catalogue.",
    error.code ?? error.name,
  );
  process.exitCode = 1;
});
