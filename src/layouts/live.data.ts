"use server";

import { sql } from "drizzle-orm";
import { db } from "@/db";
import { requireUser } from "@/lib/dal";
import { istDate } from "@/lib/day";

/** Small tables, read whole: any change in them is seen at once. */
const SMALL = ["users", "states", "districts", "telecaller_districts", "lookup_values", "daily_stats", "appointments", "solarops_exports"];

/**
 * A short text that changes whenever anything the pages show changes. Open pages ask for it every 10 seconds and load
 * their data again only when it is different (src/router/live.ts), instead of loading everything each time.
 * - The latest call and history entry (calls, assigning, status changes, imports) and the small tables: seen as soon as saved.
 * - Postgres's own count of rows added, changed and deleted: catches anything else, up to 10 s later.
 *   caller_presence is left out: it changes every 30 s per open page, and the screens showing it refresh themselves.
 * - The day: "today" lists roll over at midnight.
 */
export async function loadDataVersion(): Promise<string> {
  await requireUser();
  const small = SMALL.map((t) => sql`(select count(*) || ':' || coalesce(sum(hashtextextended(t::text, 0)), 0) from ${sql.identifier(t)} t)`);
  const r = await db.execute<{ v: string }>(sql`
    select md5(concat_ws('.', (select max(id) from calls), (select max(id) from lead_events), ${sql.join(small, sql`, `)},
      (select sum(n_tup_ins + n_tup_upd + n_tup_del) from pg_stat_user_tables where schemaname = 'public' and relname <> 'caller_presence'))) as v`);
  return `${istDate()}.${r.rows[0].v}`;
}
