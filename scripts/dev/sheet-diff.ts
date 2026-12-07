// Read-only: compares a fresh download of "RS Maha Leads" with the copy the app was migrated from,
// for the rows already in the app, and says which changed rows were also worked in the app.
// Run: npx tsx --conditions=react-server scripts/dev/sheet-diff.ts <fresh.xlsx|.csv|.json> [old.json]
// Writes migration-output/sheet_changes_<today>.csv (gitignored: customer data).
import "dotenv/config";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import Papa from "papaparse";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { istDate } from "@/lib/day";

type Row = unknown[];
const C = { id: 0, ldate: 1, src: 2, name: 5, mob: 8, dist: 9, called: 13, tc: 14, stage: 15, survey: 17, resched: 18, vtime: 19, fu: 20, rem: 21, fe: 22 } as const;
const FIELDS: [string, number][] = [
  ["Called on", C.called], ["Telecaller", C.tc], ["Stage", C.stage], ["Survey date", C.survey], ["Visit date", C.resched],
  ["Visit time", C.vtime], ["Follow-up", C.fu], ["Remarks", C.rem], ["Field expert", C.fe],
  ["Name", C.name], ["Mobile", C.mob], ["District", C.dist],
];
const LATER_FROM = 23, LATER_TO = 36; // X:AK, field expert / SolarOps columns

async function readRows(f: string): Promise<{ rows: Row[]; firstRow: number }> {
  const lower = f.toLowerCase();
  if (lower.endsWith(".json")) return { rows: JSON.parse(readFileSync(f, "utf8")), firstRow: 4 };
  let grid: Row[];
  if (lower.endsWith(".csv")) grid = Papa.parse<string[]>(readFileSync(f, "utf8").replace(/^﻿/, "")).data;
  else if (lower.endsWith(".xlsx")) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(f);
    const ws = wb.getWorksheet("RS Maha Leads") ?? wb.worksheets[0];
    grid = [];
    ws.eachRow({ includeEmpty: true }, (row, n) => {
      const vals: unknown[] = [];
      row.eachCell({ includeEmpty: true }, (cell, col) => {
        const v = cell.value as unknown;
        vals[col - 1] = v && typeof v === "object" && !(v instanceof Date) ? ((v as { text?: string; result?: unknown }).text ?? (v as { result?: unknown }).result ?? "") : v;
      });
      grid[n - 1] = vals;
    });
    for (let i = 0; i < grid.length; i++) grid[i] ??= [];
  } else throw new Error("Use the .xlsx, .csv or .json download of the tab.");
  const header = grid.slice(0, 15).findIndex((r) => /mobile/i.test(String(r[C.mob] ?? "")));
  if (header < 0) throw new Error('Column I should be "MOBILE" in one of the first 15 rows.');
  // Keep blank rows here so row numbers stay true to the sheet.
  return { rows: grid.slice(header + 1), firstRow: header + 2 };
}

const MONS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const p2 = (n: number) => String(n).padStart(2, "0");
/** Dates in any of the sheet's spellings → YYYY-MM-DD, so "7-12-2026" and a date cell compare equal. Other text: trimmed. */
function norm(v: unknown): string {
  if (v == null) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = String(v).trim().replace(/\s+/g, " ");
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/))) return `${+m[3] < 100 ? 2000 + +m[3] : m[3]}-${p2(+m[2])}-${p2(+m[1])}`;
  if ((m = s.match(/^(\d{1,2})[- ]([A-Za-z]{3})[A-Za-z]*[- ](\d{4})$/)) && MONS[m[2].toLowerCase()])
    return `${m[3]}-${p2(MONS[m[2].toLowerCase()])}-${p2(+m[1])}`;
  return s;
}

async function main() {
  const freshFile = process.argv[2];
  const oldFile = process.argv[3] ?? "migration-output/rs_maha_leads_2026-12-07b.json";
  if (!freshFile) throw new Error("Usage: sheet-diff.ts <fresh download> [old.json]");
  const fresh = await readRows(freshFile);
  const old = await readRows(oldFile);
  const at = (x: { rows: Row[]; firstRow: number }, sheetRow: number) => x.rows[sheetRow - x.firstRow] ?? [];

  // Rows already in the app, and whether the app has worked them since the migration.
  const inApp = (
    await db.execute<{ row: number; id: number; app_calls: number; app_moves: number; status: string; owner: string | null }>(sql`
      select l.sheet_row as row, l.id, l.status, u.name as owner,
        (select count(*) from calls c where c.lead_id = l.id)::int as app_calls,
        (select count(*) from lead_events e where e.lead_id = l.id and e.user_id is not null
           and e.type in ('assigned', 'status_changed', 'reopened') and e.at > l.created_at + interval '1 minute')::int as app_moves
      from leads l left join users u on u.id = l.owner_id where l.sheet_row is not null`)
  ).rows;

  const out: string[][] = [["Sheet row", "Lead ID", "Lead no.", "Field", "Before", "Now", "Worked in the app", "App status", "App owner"]];
  const byField = new Map<string, number>();
  const stageMoves = new Map<string, number>();
  let rowsChanged = 0, clashes = 0, newlyCalled = 0, idShift = 0;
  const calledByTc = new Map<string, number>();

  for (const L of inApp) {
    const a = at(old, L.row), b = at(fresh, L.row);
    // Same row? The lead number (A) was blank on some rows at migration; the mobile must still match.
    if (norm(a[C.mob]) !== norm(b[C.mob]) && norm(a[C.mob]) && norm(b[C.mob])) idShift++;
    const changes: [string, string, string][] = [];
    for (const [label, col] of FIELDS) {
      const x = norm(a[col]), y = norm(b[col]);
      if (x !== y) changes.push([label, x, y]);
    }
    for (let col = LATER_FROM; col <= LATER_TO; col++) {
      const x = norm(a[col]), y = norm(b[col]);
      if (x !== y) changes.push([`Column ${String.fromCharCode(65 + Math.floor(col / 26) - 1)}${String.fromCharCode(65 + (col % 26))}`, x, y]);
    }
    if (!changes.length) continue;
    rowsChanged++;
    const worked = L.app_calls > 0 || L.app_moves > 0;
    if (worked) clashes++;
    for (const [label, x, y] of changes) {
      byField.set(label, (byField.get(label) ?? 0) + 1);
      if (label === "Stage") stageMoves.set(`${x || "(blank)"} → ${y || "(blank)"}`, (stageMoves.get(`${x || "(blank)"} → ${y || "(blank)"}`) ?? 0) + 1);
      if (label === "Called on" && y) {
        newlyCalled++;
        const tc = norm(b[C.tc]) || "(no name)";
        calledByTc.set(tc, (calledByTc.get(tc) ?? 0) + 1);
      }
      out.push([String(L.row), String(L.id), norm(b[C.id]), label, x, y, worked ? `yes (${L.app_calls} calls, ${L.app_moves} moves)` : "", L.status, L.owner ?? ""]);
    }
  }

  const lastOld = old.firstRow + old.rows.length - 1;
  const lastFresh = fresh.firstRow + fresh.rows.length - 1;
  console.log(`Old copy: rows ${old.firstRow}–${lastOld} · fresh download: rows ${fresh.firstRow}–${lastFresh}`);
  if (lastFresh > lastOld) console.log(`New rows below the old copy: ${lastFresh - lastOld} (import those with migrate:sheet)`);
  console.log(`Rows already in the app: ${inApp.length} · changed in the sheet: ${rowsChanged} · of those also worked in the app: ${clashes}`);
  if (idShift) console.log(`WARNING: ${idShift} rows have a different mobile at the same row number: rows may have been inserted or deleted.`);
  console.log("\nChanged fields:");
  for (const [k, v] of [...byField].sort((p, q) => q[1] - p[1])) console.log(`  ${k.padEnd(16)} ${v}`);
  console.log(`\nNew or changed "Called on" dates: ${newlyCalled}`);
  for (const [k, v] of [...calledByTc].sort((p, q) => q[1] - p[1])) console.log(`  ${k.padEnd(16)} ${v}`);
  console.log("\nStage moves:");
  for (const [k, v] of [...stageMoves].sort((p, q) => q[1] - p[1]).slice(0, 25)) console.log(`  ${k.padEnd(52)} ${v}`);

  const file = path.resolve("migration-output", `sheet_changes_${istDate()}.csv`);
  writeFileSync(file, Papa.unparse(out), "utf8");
  console.log(`\nEvery change, row by row: ${file}`);
  process.exit(0);
}
main();
