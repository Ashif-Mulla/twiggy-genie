import "dotenv/config";
import { database } from "../src/db/client";
import { cleanupExpiredRateLimits } from "../src/security/rate-limit";
try { console.log({ expiredRateLimitsRemoved: await cleanupExpiredRateLimits() }); }
finally { await database().$disconnect(); }
