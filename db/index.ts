import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema.ts";

// Cache the pool on globalThis so dev hot-reloads don't open new connections.
const globalForDb = globalThis as unknown as { pool?: Pool };

const pool =
  globalForDb.pool ?? new Pool({
    connectionString: process.env.DATABASE_URL,
    // Connecting to Neon takes most of a second, so connections are kept for 5 minutes, not the default 10 seconds.
    // Not on Vercel: paused functions could wake up holding dead connections, and connecting is quick within one region.
    idleTimeoutMillis: process.env.VERCEL ? 10_000 : 5 * 60_000,
    keepAlive: true,
  });

// Neon closes idle connections when it goes to sleep. Without a listener that would stop the server;
// the pool replaces the connection on the next query.
if (!globalForDb.pool) pool.on("error", (error) => console.error("Idle database connection closed:", error.message));

if (process.env.NODE_ENV !== "production") globalForDb.pool = pool;

export const db = drizzle(pool, { schema });
