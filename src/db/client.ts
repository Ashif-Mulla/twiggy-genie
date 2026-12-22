import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client";
const scope = globalThis as typeof globalThis & { db?: PrismaClient };
export function database() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw Error("DATABASE_URL missing");
  return (scope.db ??= new PrismaClient({
    adapter: new PrismaPg({
      connectionString,
      max: 3,
      connectionTimeoutMillis: 8000,
    }),
  }));
}
