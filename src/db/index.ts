import "server-only";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is not set (copy .env.example to .env)");

// Reuse one pool across hot reloads in development.
const globalForDb = globalThis as unknown as { leadCrmPool?: Pool };
const pool = globalForDb.leadCrmPool ?? new Pool({ connectionString, max: 10 });
if (process.env.NODE_ENV !== "production") globalForDb.leadCrmPool = pool;

export const db = drizzle(pool, { schema });
export * from "./schema";
