// Reads the "RS Maha Leads" tab (columns A:W) the way the sheet shows it, live from Google or from a download,
// and the small parsers the sheet migration uses (scripts/migrate-sheet.ts), so both read a row the same way.
import "server-only";
import { readFileSync } from "node:fs";
import ExcelJS from "exceljs";
import Papa from "papaparse";
import { istDayStart } from "@/lib/day";
import { isInvalidDate, rawCellValues } from "@/lib/import/xlsx-raw";
import { readRows, type SheetConfig } from "./client";

export const C = { id: 0, ldate: 1, src: 2, pri: 3, wa: 4, name: 5, cno: 6, first: 7, mob: 8, dist: 9, addr: 10, units: 11, bill: 12, called: 13, tc: 14, stage: 15, seg: 16, survey: 17, resched: 18, vtime: 19, fu: 20, rem: 21, fe: 22 } as const;
export type SheetRows = { rows: string[][]; firstRow: number };

export const cell = (r: string[], k: keyof typeof C) => (r[C[k]] ?? "").trim();

function fromGrid(grid: string[][]): SheetRows {
  const header = grid.slice(0, 15).findIndex((r) => /mobile/i.test(r[C.mob] ?? ""));
  if (header < 0) throw new Error('Column I should be "MOBILE" in one of the first 15 rows.');
  // Blank rows are kept so every row keeps its true sheet row number.
  return { rows: grid.slice(header + 1).map((r) => r ?? []), firstRow: header + 2 };
}

/** The live tab, as shown (formatted text): a date typed "7-12-2026" reads exactly as the team sees it. */
export async function readSheetLive(c: SheetConfig): Promise<SheetRows> {
  return fromGrid(await readRows(c, "A:W"));
}

/** A date cell turned into the text the sheet shows (see asShown in scripts/migrate-sheet.ts). */
function asShown(v: Date, fmt: string): string {
  if (Number.isNaN(v.getTime())) return "";
  const f = fmt.toLowerCase().replace(/"/g, "");
  const p = (x: number) => String(x).padStart(2, "0");
  if (/h/.test(f) && !/[dy]/.test(f)) {
    const h = v.getUTCHours();
    return `${h % 12 || 12}:${p(v.getUTCMinutes())} ${h < 12 ? "AM" : "PM"}`;
  }
  if (/^m{1,2}[-/.]d/.test(f) && !/mmm/.test(f)) return `${p(v.getUTCMonth() + 1)}-${p(v.getUTCDate())}-${v.getUTCFullYear()}`;
  return v.toISOString().slice(0, 10);
}

/** A downloaded .xlsx or .csv of the tab, from disk. */
export async function readSheetFile(f: string, tab = "RS Maha Leads"): Promise<SheetRows> {
  return readSheetBuffer(readFileSync(f), f, tab);
}

/** A downloaded .xlsx or .csv of the tab (File → Download in Google Sheets), as uploaded. */
export async function readSheetBuffer(buf: Buffer, name: string, tab = "RS Maha Leads"): Promise<SheetRows> {
  const lower = name.toLowerCase();
  if (lower.endsWith(".csv")) return fromGrid(Papa.parse<string[]>(buf.toString("utf8").replace(/^﻿/, "")).data.map((r) => r.map(String)));
  if (!lower.endsWith(".xlsx")) throw new Error("Use the .xlsx or .csv download of the RS Maha Leads tab.");
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const ws = wb.getWorksheet(tab) ?? (tab === "RS Maha Leads" ? wb.worksheets[0] : undefined);
  if (!ws) throw new Error(`The file has no "${tab}" tab.`);
  const grid: string[][] = [];
  // A mobile in a date-formatted cell comes out as an Invalid Date: its full number is read raw below.
  const lost = new Map<string, [number, number]>();
  ws.eachRow({ includeEmpty: true }, (row, n) => {
    const vals: string[] = [];
    row.eachCell({ includeEmpty: true }, (c, col) => {
      if (col > 23) return;
      const v = c.value as unknown;
      if (isInvalidDate(v)) lost.set(c.address, [n - 1, col - 1]);
      vals[col - 1] =
        v instanceof Date ? asShown(v, c.numFmt ?? "")
        : v && typeof v === "object" ? String((v as { text?: string; result?: unknown }).text ?? (v as { result?: unknown }).result ?? "")
        : String(v ?? "");
    });
    grid[n - 1] = Array.from(vals, (x) => x ?? "");
  });
  for (let i = 0; i < grid.length; i++) grid[i] ??= [];
  if (lost.size) {
    const raw = await rawCellValues(buf, ws.name, new Set(lost.keys()));
    for (const [ref, [r, c]] of lost) grid[r][c] = raw.get(ref) ?? "";
  }
  return fromGrid(grid);
}

// ---------- parsers (same rules as the migration) ----------
const MONS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const p2 = (n: number) => String(n).padStart(2, "0");
const mk = (y: number, m: number, d: number) => (m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 2024 && y <= 2027 ? `${y}-${p2(m)}-${p2(d)}` : "");

/** Sheet date → YYYY-MM-DD (day first, as the team types it), or "" when it can't be read. */
export function sheetDate(v: string): string {
  if (!v) return "";
  let m: RegExpMatchArray | null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  if (/^\d{5}$/.test(v)) {
    const d = new Date(Date.UTC(1899, 11, 30) + Number(v) * 864e5);
    const dd = d.getUTCDate(), mm = d.getUTCMonth() + 1;
    return dd <= 12 ? mk(d.getUTCFullYear(), dd, mm) : mk(d.getUTCFullYear(), mm, dd);
  }
  if ((m = v.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/))) {
    let y = +m[3];
    if (y < 100) y += 2000;
    return mk(y, +m[2], +m[1]);
  }
  if ((m = v.match(/^(\d{1,2})[- ]([A-Za-z]{3})[A-Za-z]*[- ](\d{4})$/))) return mk(+m[3], MONS[m[2].toLowerCase()] ?? 0, +m[1]);
  return "";
}

/** An IST day at a given hour. */
export const atHour = (day: string, hh = 10) => new Date(istDayStart(day).getTime() + hh * 3600e3);
export const dmy = (s: string) => s.split("-").reverse().join("-");

const TC: Record<string, string> = { naina: "Naina", shivani: "Shivani", pallavi: "Pallavi", pallavil: "Pallavi", anushree: "Anushree", anushre: "Anushree", bharti: "Bharti", bhart: "Bharti" };
/** "pallavil " → "Pallavi"; "" when the name is not one of the telecallers. */
export const tcName = (v: string) => TC[v.toLowerCase().replace(/\s+/g, "")] ?? "";

/** Extra district spellings seen in the sheet, on top of the aliases in the database. */
export const EXTRA_DISTRICTS: Record<string, string> = {
  amaravati: "Amravati", amrawati: "Amravati", aurangabad: "Chhatrapati Sambhajinagar", chhsambhajinagar: "Chhatrapati Sambhajinagar",
  chhatrapatisambhajinagar: "Chhatrapati Sambhajinagar", sambhajinagar: "Chhatrapati Sambhajinagar", csn: "Chhatrapati Sambhajinagar",
  ahmednagar: "Ahilyanagar", ahmadnagar: "Ahilyanagar", puna: "Pune", punecity: "Pune", pcmc: "Pune", pimpri: "Pune",
  pimprichinchwad: "Pune", chinchwad: "Pune", gondiya: "Gondia", osmanabad: "Dharashiv", bid: "Beed", navimumbai: "Thane",
  kalyan: "Thane", dombivli: "Thane", bhiwandi: "Thane", vasaivirar: "Palghar", vasai: "Palghar", virar: "Palghar",
  chandarpur: "Chandrapur", ratanagiri: "Ratnagiri",
  gadhchiroli: "Gadchiroli", yawatmal: "Yavatmal", yavtmal: "Yavatmal", raighad: "Raigad", raigadh: "Raigad", nasik: "Nashik",
  kohlapur: "Kolhapur", ratangiri: "Ratnagiri", ahilyanager: "Ahilyanagar", thanewest: "Thane", kalyanwest: "Thane",
  dombivlithane: "Thane", ulhasnagar: "Thane", badlapur: "Thane", newmumbai: "Thane", karad: "Satara", hinganghat: "Wardha",
  tuljapur: "Dharashiv",
};

/** "₹ 4,250" → "4250"; anything else is not a number (null). */
export const amount = (v: string) => {
  const s = v.replace(/[₹,\s]|rs\.?/gi, "");
  return /^\d+(\.\d+)?$/.test(s) ? String(Number(s)) : null;
};

export const DOWNSTREAM = ["Vendor Briefed", "Survey Done", "Proposal Sent", "Sale Closed", "Installed"];

/** The history note the migration writes for a row, and that a refresh writes when the row changes. */
export function sheetNote(r: string[], calledDay: string): string {
  const parts = [
    cell(r, "called") && `called on ${calledDay ? dmy(calledDay) : `"${cell(r, "called")}"`}`,
    `stage "${cell(r, "stage") || "(blank)"}"`,
    cell(r, "tc") && `telecaller ${cell(r, "tc")}`,
    cell(r, "rem") && `remarks: "${cell(r, "rem")}"`,
    cell(r, "fe") && `field expert ${cell(r, "fe")}`,
    cell(r, "fu") && `follow-up "${cell(r, "fu")}"`,
  ].filter(Boolean);
  return `From the Google Sheet: ${parts.join(" · ")}`;
}

type Outcome = "No answer" | "Busy" | "Switched off" | "Call back later" | "Interested" | "Appointment booked" | "Not interested" | "Already installed" | "Not eligible" | "Wrong number";

/**
 * The call outcome a sheet row stands for (stage first, then the telecaller's remark), so the queue can put
 * a call written in the sheet in the right tab. null: nothing to go on (blank stage and remark, Duplicates).
 */
export function sheetOutcome(stage: string, remarks: string): Outcome | null {
  const rem = (remarks.split(" | ").pop() ?? "").toLowerCase().replace(/\s+/g, " ");
  const has = (re: RegExp) => re.test(rem);
  if (stage === "Appointment Fixed" || DOWNSTREAM.includes(stage)) return "Appointment booked";
  if (stage === "Already Installed") return "Already installed";
  if (stage === "Lost / Not Interested") {
    if (has(/eli?gib|eilgib|eligab/)) return "Not eligible";
    if (has(/wrong|invalid/)) return "Wrong number";
    return "Not interested";
  }
  if (stage === "Interested - Call Later") return has(/call ?back|call later|not an?n?swer|busy|call cut|after/) ? "Call back later" : "Interested";
  if (stage === "Assigned" || stage === "") {
    if (has(/switch|out of (service|network|coverage)|not reachable/)) return "Switched off";
    if (has(/busy|call cut|cut the call/)) return "Busy";
    if (has(/wrong|invalid/)) return "Wrong number";
    if (has(/not req|not interest|not intrest/)) return "Not interested";
    if (has(/call ?back|call later/)) return "Call back later";
    if (has(/answer|anwer|ring|respond|pick/)) return "No answer";
    return stage === "Assigned" ? "No answer" : null; // called, nothing more said
  }
  return null;
}
