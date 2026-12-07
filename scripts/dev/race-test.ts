// Dev check: two assignments at the same moment must never give one lead twice.
// Run: npx tsx --conditions=react-server scripts/dev/race-test.ts
import "dotenv/config";
import { inArray, sql } from "drizzle-orm";
import { db, leads, leadEvents, users } from "@/db";
import { assignLeads } from "@/lib/assign/service";

async function main() {
  const tcs = await db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(inArray(users.name, ["Naina", "Shivani"]));
  const [a, b] = tcs;
  const before = new Date();
  const [r1, r2] = await Promise.all([
    assignLeads([{ userId: a.id, count: 50, districtId: null }], { from: null, to: null }, a.id),
    assignLeads([{ userId: b.id, count: 50, districtId: null }], { from: null, to: null }, b.id),
  ]);
  const got = await db.execute<{ lead_id: number; n: number }>(
    sql`select lead_id, count(*)::int n from lead_events where type='assigned' and at >= ${before} group by lead_id`,
  );
  const twice = got.rows.filter((r) => r.n > 1).length;
  console.log(
    `A got ${r1.get(a.id)}, B got ${r2.get(b.id)}, distinct leads ${got.rows.length}, given twice: ${twice}`,
  );
  // Undo the test so the demo numbers stay as they were.
  const ids = got.rows.map((r) => r.lead_id);
  await db.update(leads).set({ ownerId: null, assignedAt: null }).where(inArray(leads.id, ids));
  await db.delete(leadEvents).where(sql`type='assigned' and at >= ${before}`);
  process.exit(twice ? 1 : 0);
}
main();
