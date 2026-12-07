// Test for the sheet → CRM fetch: edits a downloaded copy of the tab the way a telecaller would, then checks
// the plan, applies it, checks the database, and checks that a second run changes nothing.
// Writes to the database, so it refuses to run unless DATABASE_URL names a test copy (contains "test").
//   DATABASE_URL=postgres://…/leadcrm_test npx tsx --conditions=react-server scripts/dev/sheet-fetch-test.ts <download.xlsx>
import "dotenv/config";
import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { appointments, calls, db, leadEvents, leads, users } from "@/db";
import { istDate } from "@/lib/day";
import { applyFetch, planFetch } from "@/lib/gsheet/fetch";
import { C, readSheetFile } from "@/lib/gsheet/rows";

if (!/test/.test(process.env.DATABASE_URL ?? "")) {
  console.error("Run this against a test copy of the database (DATABASE_URL must contain \"test\").");
  process.exit(1);
}
let failed = 0;
const check = (name: string, ok: boolean, info = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${info ? ` (${info})` : ""}`);
};
const today = istDate();
const dmyToday = today.split("-").reverse().join("-");

async function main() {
  const sheet = await readSheetFile(process.argv[2]);
  const rowOf = (n: number) => sheet.rows[n - sheet.firstRow];
  const setCell = (n: number, k: keyof typeof C, v: string) => { rowOf(n)[C[k]] = v; };
  const called = new Set((await db.selectDistinct({ id: calls.leadId }).from(calls)).map((x) => x.id));
  const pick = async (status: string, extra?: ReturnType<typeof sql>) =>
    (await db.select().from(leads).where(and(eq(leads.status, status as "New"), sql`${leads.sheetRow} is not null`, isNull(leads.repeatOf), sql`${leads.mobile} is not null`, extra)).limit(50)).find((l) => !called.has(l.id))!;
  const shivani = (await db.select().from(users).where(eq(users.name, "Shivani")))[0];

  // a) called lead goes Lost in the sheet, with a remark
  const a = await pick("In progress");
  setCell(a.sheetRow!, "stage", "Lost / Not Interested");
  setCell(a.sheetRow!, "rem", "Test: not interested, has a loan");
  // b) new lead called today by Shivani: interested, follow-up on a date
  const b = await pick("New", sql`${leads.ownerId} is null`);
  setCell(b.sheetRow!, "tc", "Shivani");
  setCell(b.sheetRow!, "called", dmyToday);
  setCell(b.sheetRow!, "stage", "Interested - Call Later");
  setCell(b.sheetRow!, "fu", "15-12-2026");
  // c) appointment fixed for a future day
  const c = await pick("Callback scheduled");
  setCell(c.sheetRow!, "stage", "Appointment Fixed");
  setCell(c.sheetRow!, "resched", "20-12-2026");
  setCell(c.sheetRow!, "vtime", "11:00 AM");
  // d) a lead with a newer call in the CRM: the sheet's older stage must not win
  const [withCall] = await db.select({ id: leads.id, row: leads.sheetRow, status: leads.status }).from(leads).innerJoin(calls, eq(calls.leadId, leads.id)).where(sql`${leads.sheetRow} is not null`).limit(1);
  if (withCall) setCell(withCall.row!, "stage", "Duplicates");
  // e) a new row with a new number, f) a new row repeating b's number
  const last = sheet.firstRow + sheet.rows.length;
  const blank = () => Array.from({ length: 23 }, () => "");
  const e = blank(); e[C.mob] = "9000012345"; e[C.name] = "Test New Lead"; e[C.stage] = "Assigned"; e[C.tc] = "Naina"; e[C.dist] = "Pune";
  const f = blank(); f[C.mob] = b.mobile!; f[C.name] = "Test Repeat";
  sheet.rows.push(e, f);

  const plan = await planFetch(sheet, today);
  const up = (id: number) => plan.updates.find((u) => u.leadId === id);
  check("a: status → Not interested", up(a.id)?.set.status === "Not interested", JSON.stringify(up(a.id)?.changes));
  check("b: owner Shivani, Callback scheduled, next call 15-12", up(b.id)?.set.ownerId === shivani.id && up(b.id)?.set.status === "Callback scheduled" && istDate(up(b.id)!.set.nextCallAt!) === "2026-12-15");
  check("c: appointment created", !!up(c.id)?.appt && "create" in up(c.id)!.appt! && up(c.id)?.set.status === "Appointment booked");
  if (withCall) check("d: CRM's newer call kept", plan.keptCrm.some((k) => k.leadId === withCall.id) && !up(withCall.id)?.set.status);
  check("e, f: two new leads", plan.fresh.length === 2 && plan.fresh.some((x) => x.row === last && x.mobile === "9000012345") && plan.fresh.some((x) => x.row === last + 1 && x.values.repeatOf === b.id));
  check("no other changes", plan.updates.length === (withCall ? 4 : 3), `${plan.updates.length} updates`);

  const r = await applyFetch(plan, shivani.id, "test");
  const get = async (id: number) => (await db.select().from(leads).where(eq(leads.id, id)))[0];
  check("applied", r.updated === plan.updates.length && r.added === 2);
  check("a in DB", (await get(a.id)).status === "Not interested" && (await get(a.id)).sheetStage === "Lost / Not Interested");
  const B = await get(b.id);
  check("b in DB", B.ownerId === shivani.id && B.status === "Callback scheduled" && B.sheetCalledOn === today && B.doneOn === today);
  check("c appointment in DB", (await db.select().from(appointments).where(and(eq(appointments.leadId, c.id), ne(appointments.status, "cancelled")))).some((x) => x.apptDate === "2026-12-20" && x.timeSlot === "11:00 AM"));
  if (withCall) check("d status unchanged", (await get(withCall.id)).status === withCall.status);
  const notes = await db.select().from(leadEvents).where(eq(leadEvents.leadId, a.id));
  check("a history note has the remark", notes.some((n) => n.newValue?.includes('remarks: "Test: not interested, has a loan"')));
  const again = await planFetch(sheet, today);
  check("second run changes nothing", !again.updates.length && !again.fresh.length, `${again.updates.length} updates, ${again.fresh.length} new`);
  console.log(failed ? `${failed} FAILED` : "All passed");
  process.exitCode = failed ? 1 : 0;
}
main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => db.$client.end());
