// Dev check (read-only): times the "who got which leads" query for today.
import "dotenv/config";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { assignedOn } from "@/lib/assign/service";
import { istDate } from "@/lib/day";
async function main() {
  console.log((await db.execute(sql`select count(*) from lead_events`)).rows);
  console.time("assignedOn");
  const r = await assignedOn(istDate(), null);
  console.timeEnd("assignedOn");
  console.log(r.total, r.rows.length, r.perPerson);
  process.exit(0);
}
main();
