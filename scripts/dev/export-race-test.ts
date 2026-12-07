// Dev check (week 5): three "Export for SolarOps" clicks at the same moment must export every
// booked appointment exactly once. Uses 30 throwaway appointments on unassigned leads and removes them after.
// Run: npx tsx --conditions=react-server scripts/dev/export-race-test.ts
import "dotenv/config";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { appointments, db, leadEvents, leads, solaropsExports, users } from "@/db";
import { createExport } from "@/lib/appointments/service";

async function main() {
  const [mgr] = await db.select({ id: users.id }).from(users).where(eq(users.role, "manager")).limit(1);
  const pending = await db
    .select({ id: appointments.id })
    .from(appointments)
    .where(and(inArray(appointments.status, ["booked", "confirmed", "rescheduled"]), isNull(appointments.exportedAt)));
  if (pending.length) throw new Error(`Export the ${pending.length} waiting appointments first; this test needs a clean start.`);

  const sample = await db
    .select({ id: leads.id, status: leads.status, next: leads.nextCallAt })
    .from(leads)
    .where(and(isNull(leads.ownerId), eq(leads.status, "New")))
    .limit(30);
  await db.update(leads).set({ status: "Appointment booked", nextCallAt: null }).where(inArray(leads.id, sample.map((l) => l.id)));
  const made = await db
    .insert(appointments)
    .values(sample.map((l) => ({ leadId: l.id, bookedBy: mgr.id, apptDate: "2026-12-30", timeSlot: "10AM-12PM", address: "Test", segment: "Residential" })))
    .returning({ id: appointments.id });

  const before = new Date();
  const ids = await Promise.all([createExport(mgr.id), createExport(mgr.id), createExport(mgr.id)]);
  const rows = await db
    .select({ id: appointments.id, exportId: appointments.exportId })
    .from(appointments)
    .where(inArray(appointments.id, made.map((m) => m.id)));
  const exported = rows.filter((r) => r.exportId != null).length;
  const perExport = ids.map((id) => rows.filter((r) => r.exportId === id).length);
  console.log(`exports ${JSON.stringify(ids)} took ${JSON.stringify(perExport)}; ${exported} of ${made.length} exported, total rows ${perExport.reduce((a, b) => a + b, 0)}`);
  const ok = exported === made.length && perExport.reduce((a, b) => a + b, 0) === made.length;

  // Undo.
  await db.delete(appointments).where(inArray(appointments.id, made.map((m) => m.id)));
  const real = ids.filter((x): x is number => x != null);
  if (real.length) await db.delete(solaropsExports).where(inArray(solaropsExports.id, real));
  await db.delete(leadEvents).where(and(inArray(leadEvents.leadId, sample.map((l) => l.id)), sql`${leadEvents.at} >= ${before}`));
  for (const l of sample) await db.update(leads).set({ status: l.status, nextCallAt: l.next }).where(eq(leads.id, l.id));
  console.log(ok ? "OK: each appointment exported exactly once" : "FAILED");
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
