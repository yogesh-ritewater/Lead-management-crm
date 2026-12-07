// Writes the CRM's calling data into the leads' existing rows of "RS Maha Leads" (the telecaller columns):
//   N Date of Calling · O Telecaller Name · P Pipeline Stage · U Followup Date · V Telecaller Remarks
// Rows are found by the mobile number in column I at the time of writing (rows may have moved since the migration).
// Nothing else in the sheet is touched: remarks are appended (never replaced), and a stage the field team set
// later in the pipeline (Survey Done, Proposal Sent…) is kept.
import "server-only";
import { and, asc, eq, gte, inArray } from "drizzle-orm";
import { calls, db, leads, users } from "@/db";
import { istDate, istDayStart } from "@/lib/day";
import { readMobile } from "@/lib/import/normalize";
import { readColumns, type SheetConfig, writeCells } from "./client";

export type CellChange = { leadId: number; row: number; mobile: string; col: "N" | "O" | "P" | "U" | "V"; from: string; to: string };
export type CallsPlan = { leads: number; changes: CellChange[]; skipped: { leadId: number; mobile: string; reason: string }[] };

const COLS = { N: "Date of Calling", O: "Telecaller Name", P: "Pipeline Stage", U: "Followup Date", V: "Telecaller Remarks" } as const;
export const COLUMN_NAMES = COLS;

/** Stages set after the telecaller's part (field team / SolarOps): never replaced. */
const DOWNSTREAM = ["Vendor Briefed", "Survey Done", "Proposal Sent", "Sale Closed", "Installed"];
const OPEN = ["New", "In progress", "Callback scheduled"];

/** CRM status → the sheet's Pipeline Stage dropdown. */
export function stageFor(status: string, current: string): string {
  if (DOWNSTREAM.includes(current.trim())) return current;
  switch (status) {
    case "New":
    case "In progress":
      return "Assigned";
    case "Callback scheduled":
      return "Interested - Call Later";
    case "Appointment booked":
    case "Exported to SolarOps":
      return "Appointment Fixed";
    case "Not interested":
    case "Not eligible":
    case "Unreachable":
    case "Wrong number":
      return "Lost / Not Interested";
    case "Already installed":
      return "Already Installed";
    case "Duplicate":
      return "Duplicates";
    default:
      return current;
  }
}

const dmy = (d: Date) => istDate(d).split("-").reverse().join("-");

/** Works out every cell to change. Reads the sheet; writes nothing. `since`: only leads called on or after this IST day. */
export async function planCallUpdates(c: SheetConfig, since: string | null): Promise<CallsPlan> {
  const called = await db
    .selectDistinct({ leadId: calls.leadId })
    .from(calls)
    .where(since ? gte(calls.calledAt, istDayStart(since)) : undefined);
  const ids = called.map((x) => x.leadId);
  if (!ids.length) return { leads: 0, changes: [], skipped: [] };

  const all: { leadId: number; at: Date; outcome: string; reason: string | null; remarks: string | null; name: string }[] = [];
  const info = new Map<number, { mobile: string | null; status: string; next: Date | null; sheetRow: number | null }>();
  for (let i = 0; i < ids.length; i += 5000) {
    const part = ids.slice(i, i + 5000);
    all.push(
      ...(await db
        .select({ leadId: calls.leadId, at: calls.calledAt, outcome: calls.outcome, reason: calls.reason, remarks: calls.remarks, name: users.name })
        .from(calls)
        .innerJoin(users, eq(users.id, calls.userId))
        .where(and(inArray(calls.leadId, part)))
        .orderBy(asc(calls.calledAt), asc(calls.id))),
    );
    for (const l of await db
      .select({ id: leads.id, mobile: leads.mobile, status: leads.status, next: leads.nextCallAt, sheetRow: leads.sheetRow })
      .from(leads)
      .where(inArray(leads.id, part)))
      info.set(l.id, { mobile: l.mobile, status: l.status, next: l.next, sheetRow: l.sheetRow });
  }

  const sheet = await readColumns(c, ["I", "N", "O", "P", "U", "V"]);
  const rowsOf = new Map<string, number[]>();
  sheet.I.forEach((cell, i) => {
    const m = readMobile(cell);
    for (const n of m.mobile ? [m.mobile, ...m.others] : []) rowsOf.set(n, [...(rowsOf.get(n) ?? []), i + 1]);
  });

  const byLead = new Map<number, typeof all>();
  for (const x of all) byLead.set(x.leadId, [...(byLead.get(x.leadId) ?? []), x]);

  const changes: CellChange[] = [];
  const skipped: CallsPlan["skipped"] = [];
  for (const [leadId, list] of byLead) {
    const L = info.get(leadId)!;
    if (!L.mobile) { skipped.push({ leadId, mobile: "", reason: "No valid mobile number" }); continue; }
    const rows = rowsOf.get(L.mobile) ?? [];
    const row = rows.length === 1 ? rows[0] : rows.includes(L.sheetRow ?? -1) ? L.sheetRow! : null;
    if (!row) {
      skipped.push({ leadId, mobile: L.mobile, reason: rows.length ? `Number is on ${rows.length} sheet rows (${rows.slice(0, 5).join(", ")})` : "Not in the sheet" });
      continue;
    }
    const cur = (k: keyof typeof sheet) => sheet[k][row - 1] ?? "";
    const last = list[list.length - 1];
    const want: Record<"N" | "O" | "P" | "U" | "V", string> = {
      N: dmy(last.at),
      O: last.name,
      P: stageFor(L.status, cur("P")),
      U: L.next && OPEN.includes(L.status) ? dmy(L.next) : cur("U"),
      V: cur("V"),
    };
    // Remarks: one line per CRM call, added after what the sheet already says (never replaced, never twice).
    for (const x of list) {
      const line = `${dmy(x.at)} ${x.name}: ${x.outcome}${x.reason ? ` (${x.reason})` : ""}${x.remarks ? ` – ${x.remarks}` : ""}`;
      if (!want.V.includes(line)) want.V = want.V ? `${want.V} | ${line}` : line;
    }
    for (const col of ["N", "O", "P", "U", "V"] as const)
      if (want[col] !== cur(col)) changes.push({ leadId, row, mobile: L.mobile, col, from: cur(col), to: want[col] });
  }
  return { leads: byLead.size, changes, skipped };
}

/** Writes the planned cells. Returns how many cells Google updated. */
export async function applyCallUpdates(c: SheetConfig, plan: CallsPlan): Promise<number> {
  return writeCells(c, plan.changes.map((x) => ({ cell: `${x.col}${x.row}`, value: x.to })));
}
