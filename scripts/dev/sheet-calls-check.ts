// Dev check (read-only): how much call history the Google Sheet migration left on leads.
import "dotenv/config";
import { sql } from "drizzle-orm";
import { db } from "@/db";
async function main() {
  const q = async (s: ReturnType<typeof sql>) => console.log((await db.execute(s)).rows);
  await q(sql`select count(*) all_sheet, count(last_called_at) with_called, min((last_called_at at time zone 'Asia/Kolkata')::date) first_day, max((last_called_at at time zone 'Asia/Kolkata')::date) last_day from leads where sheet_row is not null`);
  await q(sql`select u.name, count(*) called, count(*) filter (where l.sheet_stage in ('Appointment Fixed')) appt_fixed from leads l join users u on u.id=l.owner_id where l.sheet_row is not null and l.last_called_at is not null group by u.name order by 1`);
  await q(sql`select sheet_stage, count(*) from leads where sheet_row is not null and last_called_at is not null group by 1 order by 2 desc`);
  await q(sql`select to_char((last_called_at at time zone 'Asia/Kolkata')::date,'YYYY-MM') m, count(*) from leads where sheet_row is not null and last_called_at is not null group by 1 order by 1`);
  await q(sql`select count(*) app_calls from calls`);
  process.exit(0);
}
main();
