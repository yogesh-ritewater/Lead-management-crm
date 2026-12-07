// Dev check (read-only): what the database is doing right now.
import "dotenv/config";
import { sql } from "drizzle-orm";
import { db } from "@/db";
async function main() {
  const r = await db.execute(sql`select pid, state, wait_event_type, wait_event, now()-query_start as age, left(query,160) q from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid()`);
  console.log(r.rows);
  process.exit(0);
}
main();
