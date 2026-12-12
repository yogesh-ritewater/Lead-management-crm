// One-time fix (9 Dec 2026) for the leads migrated from "All_Leads_Deduplicated_09Dec2026.xlsx".
//
// In the Google Sheet, "Date of Lead" (B) and "Date of Calling" (N) cells are formatted month-first (mm-dd-yyyy).
// Telecallers type day-first, so "12-08-2026" (12 Aug) is stored by Google as 8 Dec and shown back as "12-08-2026".
// Only dates whose day is 12 or less can be misread like this: "19-09-2026" stays text and reads correctly.
// The migration normally reads a date the way the sheet shows it, which undoes the swap. The de-duplicated file
// re-stamped every date as "08-Dec-2026", so the stored (swapped) date came through. This puts day and month back
// for every B / N cell that file holds as a date. Survey / reschedule dates use "17-Aug-2026" and were right.
//
// Run:  npx tsx scripts/fix-sheet-dates.ts <All_Leads_Deduplicated.xlsx> [--apply]
//       Without --apply nothing is written: it lists what would change.
import "dotenv/config";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import { and, desc, eq, inArray, like, sql } from "drizzle-orm";
import { db, imports, leads } from "@/db";
import { istDate, istDayStart } from "@/lib/day";

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--"));
const APPLY = args.includes("--apply");
const TAB = "All Leads (Unique)";
if (!file) {
  console.error("Usage: npx tsx scripts/fix-sheet-dates.ts <All_Leads_Deduplicated.xlsx> [--apply]");
  process.exit(1);
}

const p2 = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`;
/** A date cell stored month-first: put day and month back. Null when it can't have been swapped (day over 12). */
const unswap = (d: Date) => (d.getUTCDate() <= 12 ? `${d.getUTCFullYear()}-${p2(d.getUTCDate())}-${p2(d.getUTCMonth() + 1)}` : null);
const dmy = (s: string) => s.split("-").reverse().join("-");
const at = (day: string, hh: number) => new Date(istDayStart(day).getTime() + hh * 3600e3);

async function main() {
  const TODAY = istDate();
  const [imp] = await db.select({ id: imports.id }).from(imports).where(and(eq(imports.source, "Sheet migration"), like(imports.fileName, "%Deduplicated%"))).orderBy(desc(imports.id)).limit(1);
  if (!imp) throw new Error("No sheet migration from the de-duplicated file found.");

  // ---------- read the file: sheet row → corrected B / N ----------
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file!);
  const ws = wb.getWorksheet(TAB);
  if (!ws) throw new Error(`No tab "${TAB}" in ${path.basename(file!)}.`);
  const fix = new Map<number, { lead?: [string, string]; called?: [string, string] }>();
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const f: { lead?: [string, string]; called?: [string, string] } = {};
    const b = row.getCell(2).value, c = row.getCell(14).value;
    if (b instanceof Date) { const to = unswap(b); if (to && to !== ymd(b)) f.lead = [ymd(b), to]; }
    if (c instanceof Date) { const to = unswap(c); if (to && to !== ymd(c)) f.called = [ymd(c), to]; }
    if (f.lead || f.called) fix.set(n, f);
  });

  // ---------- match to the migrated leads, only where the app still holds the swapped date ----------
  const rows = await db
    .select({ id: leads.id, row: leads.sheetRow, leadDate: leads.leadDate, calledOn: leads.sheetCalledOn, callerId: leads.sheetCallerId, doneOn: leads.doneOn, ownerId: leads.ownerId })
    .from(leads)
    .where(and(eq(leads.importId, imp.id), inArray(leads.sheetRow, [...fix.keys()])));
  type Change = { id: number; row: number; lead?: [string, string]; called?: [string, string]; doneOn?: string | null; doneBy?: number | null };
  const changes: Change[] = [];
  let leadSkipped = 0, calledSkipped = 0;
  for (const L of rows) {
    const f = fix.get(L.row!)!;
    const ch: Change = { id: L.id, row: L.row! };
    if (f.lead) { if (L.leadDate === f.lead[0]) ch.lead = f.lead; else leadSkipped++; }
    if (f.called) {
      if (L.calledOn === f.called[0]) {
        ch.called = f.called;
        // "Marked as done today" came from the wrong calling date.
        if (f.called[0] === TODAY && L.doneOn === TODAY) { ch.doneOn = null; ch.doneBy = null; }
        if (f.called[1] === TODAY && L.callerId) { ch.doneOn = TODAY; ch.doneBy = L.callerId; }
      } else calledSkipped++;
    }
    if (ch.lead || ch.called) changes.push(ch);
  }

  const nLead = changes.filter((c) => c.lead).length, nCalled = changes.filter((c) => c.called).length;
  const future = (k: "lead" | "called") => changes.filter((c) => c[k] && c[k]![0] > TODAY).length;
  console.log(`${APPLY ? "APPLY" : "DRY RUN (nothing written)"} · ${path.basename(file!)} · import #${imp.id} · today ${TODAY}`);
  console.log(`Cells to put back: lead date ${fix.size ? [...fix.values()].filter((f) => f.lead).length : 0} · calling date ${[...fix.values()].filter((f) => f.called).length}`);
  console.log(`Leads changing: lead date ${nLead} (${future("lead")} were in the future) · calling date ${nCalled} (${future("called")} were in the future, ${changes.filter((c) => c.called?.[0] === TODAY).length} were today)`);
  console.log(`"Marked as done today" removed: ${changes.filter((c) => c.called && c.doneOn === null).length} · added (really called today): ${changes.filter((c) => c.doneOn === TODAY).length}`);
  console.log(`Left alone because the app no longer holds the swapped date: lead date ${leadSkipped} · calling date ${calledSkipped}`);
  for (const c of changes.slice(0, 8))
    console.log(`  row ${c.row} lead #${c.id}:${c.lead ? ` lead date ${dmy(c.lead[0])} → ${dmy(c.lead[1])}` : ""}${c.called ? ` · called ${dmy(c.called[0])} → ${dmy(c.called[1])}` : ""}`);

  const OUT = path.resolve("migration-output");
  mkdirSync(OUT, { recursive: true });
  const csv = [["Sheet row", "Lead", "Lead date was", "Lead date now", "Called was", "Called now"], ...changes.map((c) => [c.row, c.id, c.lead?.[0] ?? "", c.lead?.[1] ?? "", c.called?.[0] ?? "", c.called?.[1] ?? ""])]
    .map((r) => r.join(","))
    .join("\n");
  const out = path.join(OUT, `${TODAY}_${APPLY ? "" : "dry-run_"}sheet_date_fix.csv`);
  writeFileSync(out, csv);
  console.log(`List: ${out}`);
  if (!APPLY) return;

  // ---------- write ----------
  // Set-based, 2,000 leads per statement: one update per lead took hours on the hosted database.
  await db.transaction(async (tx) => {
    for (let i = 0; i < changes.length; i += 2000) {
      const json = JSON.stringify(
        changes.slice(i, i + 2000).map((c) => ({
          id: c.id,
          lead_to: c.lead?.[1] ?? null,
          lead_at: c.lead ? at(c.lead[1], 10).toISOString() : null,
          called_to: c.called?.[1] ?? null,
          called_at: c.called ? at(c.called[1], 12).toISOString() : null,
          fe_at: c.called ? at(c.called[1], 13).toISOString() : null,
          called_was_txt: c.called ? `called on ${dmy(c.called[0])}` : null,
          called_now_txt: c.called ? `called on ${dmy(c.called[1])}` : null,
          set_done: c.doneOn !== undefined,
          done_on: c.doneOn ?? null,
          done_by: c.doneBy ?? null,
        })),
      );
      const v = sql`jsonb_to_recordset(${json}::jsonb) as v(id int, lead_to date, lead_at timestamptz, called_to date, called_at timestamptz, fe_at timestamptz, called_was_txt text, called_now_txt text, set_done boolean, done_on date, done_by int)`;
      await tx.execute(sql`
        update leads l set
          lead_date = coalesce(v.lead_to, l.lead_date),
          sheet_called_on = coalesce(v.called_to, l.sheet_called_on),
          last_called_at = case when v.called_to is not null then v.called_at else l.last_called_at end,
          done_on = case when v.set_done then v.done_on else l.done_on end,
          done_by = case when v.set_done then v.done_by else l.done_by end
        from ${v} where l.id = v.id`);
      // History: the "created" entry sits on the lead date; the sheet notes on the calling date, with it in the text.
      await tx.execute(sql`update lead_events e set at = v.lead_at from ${v} where e.lead_id = v.id and v.lead_at is not null and e.type = 'created'`);
      await tx.execute(sql`
        update lead_events e set at = v.called_at, new_value = replace(e.new_value, v.called_was_txt, v.called_now_txt)
        from ${v} where e.lead_id = v.id and v.called_at is not null and e.new_value like 'From the Google Sheet: %'`);
      await tx.execute(sql`
        update lead_events e set at = v.fe_at
        from ${v} where e.lead_id = v.id and v.fe_at is not null and e.new_value like 'Field expert / SolarOps details from the sheet: %'`);
    }
  });
  console.log(`Written: ${changes.length} leads.`);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
