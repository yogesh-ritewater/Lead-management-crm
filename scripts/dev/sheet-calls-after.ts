// Dev check (read-only): sheet calls after the 0008 backfill, and sheet leads that also have app calls.
import "dotenv/config";
import { sql } from "drizzle-orm";
import { db } from "@/db";
async function main() {
  const q = async (s: ReturnType<typeof sql>) => console.log((await db.execute(s)).rows);
  await q(sql`select count(*) filled, count(sheet_caller_id) with_caller from leads where sheet_called_on is not null`);
  await q(sql`select l.id, l.sheet_row, l.sheet_stage, l.sheet_called_on from leads l where l.sheet_row is not null and exists (select 1 from calls c where c.lead_id = l.id)`);
  process.exit(0);
}
main();
