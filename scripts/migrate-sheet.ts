// One-time move of the Google Sheet tab "RS Maha Leads" into the app (spec section 10).
//
// Input is a downloaded copy of the tab, never the live sheet:
//   - .xlsx or .csv download of the tab (columns A:AK, header row found by its "MOBILE" column), or
//   - .json: an array of rows (columns A:AK) taken from row 4 down.
//
// Run:  npm run migrate:sheet -- <file> [--dry-run] [--today YYYY-MM-DD] [--tab name] [--state MH]
//   --dry-run     does everything in a transaction, runs the checks, then rolls back.
//   --replace     first removes every lead an earlier sheet migration wrote (with its history), then writes afresh.
//   --today       migration day (default: today in IST).
//   --state       code of the state the leads belong to (default MH).
//   --tab <name>  which tab of the .xlsx to read (default: "RS Maha Leads", else the first tab).
//
// Each row is copied as written: nothing is made up. A cell the sheet leaves blank stays blank, open leads
// with no date in the sheet get no next-call date, and a number repeated on a later row is still its own
// lead (linked to the first). The Dashboard lists these under "Sheet leads to sort out".
//   --notes-only  for leads already migrated: only adds the field expert / SolarOps columns (X:AK)
//                 as a history note, once per sheet row. Running it again adds nothing.
//
// Writes a report to migration-output/ (gitignored: it holds customer data).
import "dotenv/config";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import Papa from "papaparse";
import { and, eq, inArray, isNotNull, isNull, like, sql } from "drizzle-orm";
import { appointments, calls, db, districts, imports, leadEvents, leads, states, users } from "@/db";
import { istDate, istDayStart } from "@/lib/day";
import { nextBatch } from "@/lib/import/batch";
import { districtKey, readMobile } from "@/lib/import/normalize";

// ---------- arguments ----------
const args = process.argv.slice(2);
const file = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--tab" && args[i - 1] !== "--today" && args[i - 1] !== "--state");
const DRY = args.includes("--dry-run");
const REPLACE = args.includes("--replace");
const NOTES_ONLY = args.includes("--notes-only");
const todayArg = args[args.indexOf("--today") + 1];
const TAB = args.includes("--tab") ? args[args.indexOf("--tab") + 1] : undefined;
const STATE_CODE = args.includes("--state") ? args[args.indexOf("--state") + 1] : "MH";
const TODAY = args.includes("--today") && /^\d{4}-\d{2}-\d{2}$/.test(todayArg) ? todayArg : istDate();
if (!file) {
  console.error("Usage: npm run migrate:sheet -- <sheet.xlsx|.csv|.json> [--dry-run] [--today YYYY-MM-DD]");
  process.exit(1);
}
const OUT = path.resolve("migration-output");

// Sheet columns A:W (spec 7A plus the tracker's own columns).
const C = { id: 0, ldate: 1, src: 2, pri: 3, wa: 4, name: 5, cno: 6, first: 7, mob: 8, dist: 9, addr: 10, units: 11, bill: 12, called: 13, tc: 14, stage: 15, seg: 16, survey: 17, resched: 18, vtime: 19, fu: 20, rem: 21, fe: 22 } as const;
type Row = unknown[];
/** Columns X:AK: field expert and project co-ordinator inputs. Kept as a history note (SolarOps owns these stages). */
const LATER: [number, string, "date" | "text"][] = [
  [23, "Survey done", "date"], [24, "System size (kW)", "text"], [25, "Financing", "text"], [26, "Subsidy status", "text"],
  [27, "Field expert remarks", "text"], [28, "Proposal sent", "date"], [29, "Portal registry", "date"], [30, "Vendor selection", "date"],
  [31, "Agreement uploaded", "date"], [32, "Installation", "date"], [33, "Commissioning", "date"], [34, "Subsidy request", "date"],
  [35, "Subsidy deposit", "date"], [36, "Remarks", "text"],
];
const LATER_PREFIX = "Field expert / SolarOps details from the sheet: ";
const g = (r: Row, k: keyof typeof C) => {
  const v = r[C[k]];
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? "" : v.toISOString().slice(0, 10);
  return String(v ?? "").trim();
};

// ---------- reading the download ----------
/**
 * A real date cell, turned into the text the sheet shows. The team types dates day-first ("7-12-2026"),
 * but where the day is 12 or less Google reads it month-first and stores 12 July, then shows it with an
 * "mm-dd-yyyy" format as "07-12-2026". Reading that text day-first, like every typed date, gives back
 * 7 Dec. Month-name formats ("29-May-2026") are unambiguous and stay dates; time-only cells become "8:30 PM".
 */
function asShown(v: Date, fmt: string): unknown {
  if (Number.isNaN(v.getTime())) return "";
  const f = fmt.toLowerCase().replace(/"/g, "");
  const p = (x: number) => String(x).padStart(2, "0");
  if (/h/.test(f) && !/[dy]/.test(f)) {
    const h = v.getUTCHours();
    return `${h % 12 || 12}:${p(v.getUTCMinutes())} ${h < 12 ? "AM" : "PM"}`;
  }
  if (/mmm/.test(f)) return v;
  if (/^m{1,2}[-/.]d/.test(f)) return `${p(v.getUTCMonth() + 1)}-${p(v.getUTCDate())}-${v.getUTCFullYear()}`;
  return v;
}

async function readRows(f: string): Promise<{ rows: Row[]; firstRow: number }> {
  const lower = f.toLowerCase();
  if (lower.endsWith(".json")) return { rows: JSON.parse(readFileSync(f, "utf8")), firstRow: 4 };
  let grid: Row[];
  if (lower.endsWith(".csv")) grid = Papa.parse<string[]>(readFileSync(f, "utf8").replace(/^﻿/, "")).data;
  else if (lower.endsWith(".xlsx")) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(f);
    const ws = TAB ? wb.getWorksheet(TAB) : (wb.getWorksheet("RS Maha Leads") ?? wb.worksheets[0]);
    if (!ws) throw new Error(`No tab named "${TAB}" in ${path.basename(f)}.`);
    grid = [];
    ws.eachRow({ includeEmpty: true }, (row, n) => {
      const vals: unknown[] = [];
      row.eachCell({ includeEmpty: true }, (cell, col) => {
        const v = cell.value as unknown;
        vals[col - 1] =
          v instanceof Date ? asShown(v, cell.numFmt ?? "")
          : v && typeof v === "object" ? ((v as { text?: string; result?: unknown }).text ?? (v as { result?: unknown }).result ?? "")
          : v;
      });
      grid[n - 1] = vals;
    });
    for (let i = 0; i < grid.length; i++) grid[i] ??= [];
  } else throw new Error("Use the .xlsx, .csv or .json download of the tab.");
  const header = grid.slice(0, 15).findIndex((r) => /mobile/i.test(String(r[C.mob] ?? "")));
  if (header < 0) throw new Error('Column I should be "MOBILE" in one of the first 15 rows.');
  // Blank rows are kept (and skipped later) so every lead keeps its true sheet row number.
  return { rows: grid.slice(header + 1), firstRow: header + 2 };
}

// ---------- dates ----------
const MONS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const p2 = (n: number) => String(n).padStart(2, "0");
const mk = (y: number, m: number, d: number) => (m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 2024 && y <= 2027 ? `${y}-${p2(m)}-${p2(d)}` : "");
/** Sheet date → YYYY-MM-DD, or "" when it can't be read. */
function pd(v: string): string {
  if (!v) return "";
  let m: RegExpMatchArray | null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  // Serial-number dates in this sheet were typed dd-mm but stored as mm-dd (46028 = "06 Jan" is really 01 Jun),
  // so day and month are swapped back when the day can be a month (found while building the prototype).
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
const at = (day: string, hh = 10) => new Date(istDayStart(day).getTime() + hh * 3600e3);
const dmy = (s: string) => s.split("-").reverse().join("-");

// ---------- clean-ups (spec 10) ----------
const TC: Record<string, string> = { naina: "Naina", shivani: "Shivani", pallavi: "Pallavi", pallavil: "Pallavi", anushree: "Anushree", anushre: "Anushree", bharti: "Bharti", bhart: "Bharti" };
const tcName = (v: string) => TC[v.toLowerCase().replace(/\s+/g, "")] ?? "";
// Extra spellings seen in the sheet, on top of the district aliases in the database.
const EXTRA: Record<string, string> = {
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
/** "₹ 4,250" → "4250". Anything else ("200-300", "approx 3k") is not a number: left blank, kept as written in the history. */
const amount = (v: string) => {
  const s = v.replace(/[₹,\s]|rs\.?/gi, "");
  return /^\d+(\.\d+)?$/.test(s) ? String(Number(s)) : null;
};

type Status = "New" | "In progress" | "Callback scheduled" | "Appointment booked" | "Exported to SolarOps" | "Not interested" | "Already installed" | "Duplicate";
const STATUSES: Status[] = ["New", "In progress", "Callback scheduled", "Appointment booked", "Exported to SolarOps", "Not interested", "Already installed", "Duplicate"];
const DOWNSTREAM = ["Vendor Briefed", "Survey Done", "Proposal Sent", "Sale Closed", "Installed"];
const STAGE_TO_STATUS: Record<string, string> = {
  Assigned: "In progress / New", "": "New", "Interested - Call Later": "Callback scheduled", "Appointment Fixed": "Appointment booked / Exported",
  "Lost / Not Interested": "Not interested", "Already Installed": "Already installed", Duplicates: "Duplicate",
};

type Note = { at: Date; text: string; byOwner: boolean };
type M = {
  row: number; no: string; stage: string; mobile: string | null; key: string; mobileRaw: string | null; otherMobiles: string | null;
  consumerName: string | null; firstName: string | null; electricityConsumerNo: string | null;
  districtId: number | null; districtRaw: string | null; address: string | null; units: string | null; billAmount: string | null;
  leadSource: string | null; leadDate: string | null; waStatus: string | null; priority: string | null; segment: string | null;
  status: Status; owner: string; nextCallAt: Date | null; attempts: number; lastOutcome: null; lastCalledAt: Date | null;
  repeatOf: M | null; // the first row with the same number
  appt: { date: string; slot: string; address: string; segment: string; exported: boolean } | null;
  notes: Note[];
};

/** "Survey done 12-05-2026 · System size (kW) 3 · …" from columns X:AK, or null when they are empty. */
function laterNote(r: Row): string | null {
  const parts: string[] = [];
  for (const [i, label, kind] of LATER) {
    const v = r[i] instanceof Date ? (r[i] as Date).toISOString().slice(0, 10) : String(r[i] ?? "").trim();
    if (!v || v === "-" || v === "—") continue;
    const d = kind === "date" ? pd(v) : "";
    parts.push(/remarks$/i.test(label) ? `${label}: "${v}"` : `${label} ${d ? dmy(d) : v}`);
  }
  return parts.length ? LATER_PREFIX + parts.join(" · ") : null;
}

/** --notes-only: adds the X:AK note to leads that are already in the app. */
async function addLaterNotes(rows: Row[]) {
  const now = new Date();
  const wanted = new Map<string, string[]>();
  for (const r of rows) {
    const note = laterNote(r);
    const mob = readMobile(g(r, "mob")).mobile;
    if (note && mob) wanted.set(mob, [...(wanted.get(mob) ?? []), note]);
  }
  const found = wanted.size
    ? await db.select({ id: leads.id, mobile: leads.mobile }).from(leads).where(inArray(leads.mobile, [...wanted.keys()]))
    : [];
  const ids = found.map((f) => f.id);
  const have = ids.length
    ? await db
        .select({ leadId: leadEvents.leadId, v: leadEvents.newValue })
        .from(leadEvents)
        .where(and(inArray(leadEvents.leadId, ids), like(leadEvents.newValue, `${LATER_PREFIX}%`)))
    : [];
  const seen = new Set(have.map((h) => `${h.leadId}|${h.v}`));
  const add: (typeof leadEvents.$inferInsert)[] = [];
  for (const f of found)
    for (const note of new Set(wanted.get(f.mobile!)))
      if (!seen.has(`${f.id}|${note}`)) add.push({ leadId: f.id, userId: null, at: now, type: "edited", newValue: note });
  if (!DRY && add.length) await db.insert(leadEvents).values(add);
  console.log(`${DRY ? "DRY RUN · " : ""}Sheet rows with X:AK details: ${[...wanted.values()].flat().length} · leads found: ${found.length} · notes added: ${DRY ? 0 : add.length}${DRY ? ` (would add ${add.length})` : ""} · already there: ${[...wanted.values()].flat().length - add.length - (wanted.size - found.length)}`);
  const missing = [...wanted.keys()].filter((m) => !found.some((f) => f.mobile === m));
  if (missing.length) console.log(`Not in the app (invalid or never migrated): ${missing.length}`);
}

async function main() {
  const { rows, firstRow } = await readRows(file!);
  if (NOTES_ONLY) return addLaterNotes(rows);
  const now = new Date();

  // Reference data from the database. The leads go into one state (--state CODE, default MH); its districts only.
  const [st] = await db.select({ id: states.id }).from(states).where(eq(states.code, STATE_CODE));
  if (!st) throw new Error(`No state with code ${STATE_CODE}: add it under Admin → States first.`);
  const stateId = st.id;
  const dRows = await db.select().from(districts).where(eq(districts.stateId, stateId));
  const dByKey = new Map<string, number>();
  for (const d of dRows) {
    dByKey.set(districtKey(d.name), d.id);
    for (const a of d.aliases) dByKey.set(districtKey(a), d.id);
  }
  const dByName = new Map(dRows.map((d) => [d.name, d.id]));
  for (const [k, name] of Object.entries(EXTRA)) if (!dByKey.has(k) && dByName.has(name)) dByKey.set(k, dByName.get(name)!);
  const people = await db.select({ id: users.id, name: users.name, role: users.role }).from(users);
  const tcIds = new Map(people.filter((u) => u.role === "telecaller").map((u) => [u.name, u.id]));
  const admin = people.find((u) => u.role === "admin") ?? people.find((u) => u.role === "manager");
  if (!admin) throw new Error("Create the admin user first (npm run db:seed).");
  const missingTc = [...new Set(Object.values(TC))].filter((n) => !tcIds.has(n));
  if (missingTc.length) throw new Error(`Create these telecaller accounts first: ${missingTc.join(", ")}`);

  const stats = { rows: rows.length, blank: 0, noNumber: 0, cleaned: 0, company: 0, repeats: 0, apptNoDate: 0, apptPast: 0, unknownStage: 0, noTelecaller: 0 };
  const problemRows: string[][] = [];
  const unmapped = new Map<string, number>();
  const stageRows = new Map<string, number>();
  const list: M[] = [];
  const firstWithNumber = new Map<string, M>();

  rows.forEach((r, i) => {
    const sheetRow = i + firstRow;
    if (!r.some((c) => String(c ?? "").trim() !== "")) return void stats.blank++;
    const stage = g(r, "stage");
    stageRows.set(stage, (stageRows.get(stage) ?? 0) + 1);

    const m = readMobile(g(r, "mob"));
    if (m.company) { stats.company++; problemRows.push([String(sheetRow), g(r, "id"), g(r, "mob"), stage, "Company's own number: not a lead, skipped"]); return; }
    const mob = m.mobile;
    if (!mob) { stats.noNumber++; problemRows.push([String(sheetRow), g(r, "id"), g(r, "mob"), stage, `${m.problem}: saved without a number`]); }
    else if (m.raw) stats.cleaned++;

    const tcRaw = g(r, "tc");
    const owner = tcName(tcRaw);
    if (tcRaw && !owner) stats.noTelecaller++;
    const calledRaw = g(r, "called");
    const calledDay = pd(calledRaw);
    const leadDateRaw = g(r, "ldate");
    const leadDate = pd(leadDateRaw);
    const rawDist = g(r, "dist");
    let districtId: number | null = null;
    if (rawDist && rawDist !== "-" && rawDist !== "—") {
      districtId = dByKey.get(districtKey(rawDist)) ?? null;
      if (!districtId) unmapped.set(rawDist, (unmapped.get(rawDist) ?? 0) + 1);
    }
    const unitsRaw = g(r, "units"), billRaw = g(r, "bill");
    const rem = g(r, "rem");

    const L: M = {
      row: sheetRow, no: g(r, "id"), stage, mobile: mob, key: mob ?? `row ${sheetRow}`, mobileRaw: m.raw, otherMobiles: m.others.join(", ") || null,
      consumerName: g(r, "name") || null, firstName: g(r, "first") || null, electricityConsumerNo: g(r, "cno") || null,
      districtId, districtRaw: rawDist || null, address: g(r, "addr") || null,
      units: amount(unitsRaw), billAmount: amount(billRaw), leadSource: g(r, "src") || null, leadDate: leadDate || null,
      waStatus: g(r, "wa") || null, priority: g(r, "pri") || null, segment: g(r, "seg") || null,
      status: "New", owner, nextCallAt: null, attempts: 0, lastOutcome: null,
      lastCalledAt: calledDay ? at(calledDay, 12) : null, appt: null, notes: [], repeatOf: null,
    };

    // The sheet's own words, in the lead's history. Values the app can't hold exactly are kept here as written.
    const parts = [
      calledRaw && `called on ${calledDay ? dmy(calledDay) : `"${calledRaw}"`}`,
      `stage "${stage || "(blank)"}"`,
      tcRaw && `telecaller ${tcRaw}`,
      rem && `remarks: "${rem}"`,
      g(r, "fe") && `field expert ${g(r, "fe")}`,
      leadDateRaw && !leadDate && `lead date "${leadDateRaw}"`,
      unitsRaw && L.units == null && `units "${unitsRaw}"`,
      billRaw && L.billAmount == null && `bill "${billRaw}"`,
      g(r, "fu") && `follow-up "${g(r, "fu")}"`,
    ].filter(Boolean);
    L.notes.push({ at: calledDay ? at(calledDay, 12) : leadDate ? at(leadDate, 12) : now, byOwner: !!owner, text: `From the Google Sheet: ${parts.join(" · ")}` });
    const later = laterNote(r);
    if (later) L.notes.push({ at: calledDay ? at(calledDay, 13) : now, byOwner: false, text: later });

    // Stage → app status (spec 10). No dates or outcomes are made up: open leads without a date in the
    // sheet have no next call, and show on the Dashboard under "Sheet leads to sort out".
    if (stage === "Assigned") L.status = calledDay ? "In progress" : "New";
    else if (stage === "") L.status = "New";
    else if (stage === "Interested - Call Later") L.status = "Callback scheduled";
    else if (stage === "Appointment Fixed" || DOWNSTREAM.includes(stage)) {
      const ad = pd(g(r, "resched")) || pd(g(r, "survey"));
      const appt = (exported: boolean) => ({ date: ad, slot: g(r, "vtime"), address: L.address ?? "", segment: L.segment ?? "", exported });
      if (DOWNSTREAM.includes(stage)) {
        L.status = "Exported to SolarOps";
        if (ad) L.appt = appt(true);
      } else if (!ad) {
        L.status = "Appointment booked";
        stats.apptNoDate++;
      } else if (ad < TODAY) {
        L.status = "Exported to SolarOps"; // spec 10: a visit date that has passed is already with SolarOps
        L.appt = appt(true);
        stats.apptPast++;
      } else {
        L.status = "Appointment booked";
        L.appt = appt(false);
      }
    } else if (stage === "Lost / Not Interested") L.status = "Not interested";
    else if (stage === "Already Installed") L.status = "Already installed";
    else if (stage === "Duplicates") L.status = "Duplicate";
    else stats.unknownStage++; // stays New; the stage is kept as written

    // A number seen on an earlier row: this row is still its own lead, linked to the first one.
    if (mob) {
      const first = firstWithNumber.get(mob);
      if (first) { L.repeatOf = first; L.key = `row ${sheetRow}`; stats.repeats++; }
      else firstWithNumber.set(mob, L);
    }
    list.push(L);
  });

  const expected = new Map<string, number>();
  for (const L of list) expected.set(L.status, (expected.get(L.status) ?? 0) + 1);

  // ---------- write ----------
  let result: { inserted: number; skipped: number; removed: number; actual: Map<string, number>; sample: string[][]; mismatches: number } | null = null;
  try {
    await db.transaction(async (tx) => {
      // --replace: take out every lead an earlier sheet migration wrote (with its history), then write afresh.
      let removed = 0;
      if (REPLACE) {
        const old = tx.select({ id: imports.id }).from(imports).where(eq(imports.source, "Sheet migration"));
        const ids = (await tx.select({ id: leads.id }).from(leads).where(inArray(leads.importId, old))).map((x) => x.id);
        for (let i = 0; i < ids.length; i += 5000) {
          const part = ids.slice(i, i + 5000);
          await tx.delete(leadEvents).where(inArray(leadEvents.leadId, part));
          await tx.delete(calls).where(inArray(calls.leadId, part));
          await tx.delete(appointments).where(inArray(appointments.leadId, part));
        }
        await tx.update(leads).set({ repeatOf: null }).where(inArray(leads.importId, old));
        for (let i = 0; i < ids.length; i += 5000) await tx.delete(leads).where(inArray(leads.id, ids.slice(i, i + 5000)));
        removed = ids.length;
      }

      // A rerun skips sheet rows already in the app, and numbers that came in another way.
      const rowsIn = new Set((await tx.select({ r: leads.sheetRow }).from(leads).where(isNotNull(leads.sheetRow))).map((x) => x.r));
      const firsts = list.filter((L) => L.mobile && !L.repeatOf).map((L) => L.mobile!);
      const numbersIn = new Map<string, number>();
      for (let i = 0; i < firsts.length; i += 5000) {
        const got = await tx.select({ id: leads.id, mobile: leads.mobile }).from(leads).where(and(inArray(leads.mobile, firsts.slice(i, i + 5000)), isNull(leads.repeatOf)));
        for (const x of got) numbersIn.set(x.mobile!, x.id);
      }
      const toWrite = list.filter((L) => !rowsIn.has(L.row) && !(L.mobile && !L.repeatOf && numbersIn.has(L.mobile)));

      const [imp] = await tx
        .insert(imports)
        .values({ ...(await nextBatch(tx)), fileName: `Google Sheet "RS Maha Leads" (${path.basename(file!)})`, source: "Sheet migration", stateId, uploadedBy: admin.id, sheetSyncedAt: now, sheetRows: "came from the sheet", rowsTotal: rows.length, rowsInvalid: stats.company, rowsDuplicate: stats.repeats })
        .returning({ id: imports.id });

      const idOf = new Map<M, number>();
      const values = (L: M) => ({
        stateId,
        mobile: L.mobile, mobileRaw: L.mobileRaw, otherMobiles: L.otherMobiles, consumerName: L.consumerName, firstName: L.firstName,
        electricityConsumerNo: L.electricityConsumerNo, districtId: L.districtId, districtRaw: L.districtRaw, address: L.address, units: L.units,
        billAmount: L.billAmount, leadSource: L.leadSource, leadDate: L.leadDate, waStatus: L.waStatus, priority: L.priority, segment: L.segment,
        status: L.status, // Assigned in the app only: the sheet's telecaller is kept for leads she has called.
        ownerId: L.owner && L.lastCalledAt ? tcIds.get(L.owner)! : null, // The sheet gave her the lead earlier: dated by the sheet's call, else the lead date (not the day of this run,
        // or every migrated lead shows as "New assigned leads" today).
        assignedAt: L.owner && L.lastCalledAt ? L.lastCalledAt : null, nextCallAt: L.nextCallAt,
        attempts: L.attempts, lastOutcome: L.lastOutcome, lastCalledAt: L.lastCalledAt, importId: imp.id, sheetRow: L.row, sheetStage: L.stage || null,
        // The sheet's own call, kept apart from last_called_at so the dashboard still counts it after later app calls.
        sheetCalledOn: L.lastCalledAt ? istDate(L.lastCalledAt) : null,
        sheetCallerId: L.lastCalledAt && L.owner ? tcIds.get(L.owner)! : null,
        repeatOf: L.repeatOf ? (idOf.get(L.repeatOf) ?? numbersIn.get(L.repeatOf.mobile!) ?? null) : null,
        // Called in the sheet on migration day: already handled, so not left "waiting for Mark as done".
        ...(L.lastCalledAt && istDate(L.lastCalledAt) === TODAY && L.owner ? { doneOn: TODAY, doneBy: tcIds.get(L.owner)! } : {}),
      });
      // First rows of each number before their repeats, so a repeat can point to its first lead.
      // Written in two passes: a repeat needs its first lead's id, so it can't share a batch with it.
      const firstRows = toWrite.filter((L) => !L.repeatOf);
      const repeatRows = toWrite.filter((L) => L.repeatOf);
      const ordered = [...firstRows, ...repeatRows];
      for (const group of [firstRows, repeatRows])
        for (let i = 0; i < group.length; i += 1000) {
          const part = group.slice(i, i + 1000);
          const got = await tx.insert(leads).values(part.map(values)).returning({ id: leads.id, row: leads.sheetRow });
          const byRow = new Map(got.map((x) => [x.row, x.id]));
          for (const L of part) idOf.set(L, byRow.get(L.row)!);
        }
      const done = ordered;
      await tx.update(imports).set({ rowsNew: done.length }).where(eq(imports.id, imp.id));

      const events: (typeof leadEvents.$inferInsert)[] = [];
      for (const L of done) {
        const id = idOf.get(L)!;
        const ownerId = L.owner ? tcIds.get(L.owner)! : null;
        events.push({ leadId: id, userId: admin.id, at: L.leadDate ? at(L.leadDate) : now, type: "created", newValue: `Google Sheet "RS Maha Leads", row ${L.row}${L.no ? ` (${L.no})` : ""}` });
        if (ownerId) events.push({ leadId: id, userId: null, at: now, type: "assigned", newValue: String(ownerId) });
        for (const x of L.notes) events.push({ leadId: id, userId: x.byOwner ? ownerId : null, at: x.at, type: "edited", newValue: x.text });
      }
      for (let i = 0; i < events.length; i += 2000) await tx.insert(leadEvents).values(events.slice(i, i + 2000));

      const appts = done.filter((L) => L.appt).map((L) => ({
        leadId: idOf.get(L)!, bookedBy: L.owner ? tcIds.get(L.owner)! : admin.id, apptDate: L.appt!.date, timeSlot: L.appt!.slot,
        address: L.appt!.address, segment: L.appt!.segment, status: (L.appt!.exported ? "exported" : "booked") as "exported" | "booked",
        exportedAt: L.appt!.exported ? now : null,
      }));
      for (let i = 0; i < appts.length; i += 1000) await tx.insert(appointments).values(appts.slice(i, i + 1000));

      // Check 1: per-status counts in the app equal the mapping.
      const counted = await tx
        .select({ status: leads.status, n: sql<number>`count(*)`.mapWith(Number) })
        .from(leads)
        .where(eq(leads.importId, imp.id))
        .groupBy(leads.status);
      const actual = new Map(counted.map((c) => [c.status as string, c.n]));

      // Check 2: 50 random sheet rows match the app field by field.
      const byRowIn = new Map(done.map((L) => [L.row, L]));
      const pick = rows.map((r, i) => ({ r, row: i + firstRow })).filter(({ row }) => byRowIn.has(row)).sort(() => Math.random() - 0.5).slice(0, 50);
      const dbRows = await tx
        .select({ row: leads.sheetRow, mobile: leads.mobile, raw: leads.mobileRaw, name: leads.consumerName, source: leads.leadSource, units: leads.units, bill: leads.billAmount, districtRaw: leads.districtRaw, owner: users.name, stage: leads.sheetStage, wa: leads.waStatus, pri: leads.priority, seg: leads.segment })
        .from(leads)
        .leftJoin(users, eq(users.id, leads.ownerId))
        .where(inArray(leads.sheetRow, pick.map((p) => p.row)));
      const byRow = new Map(dbRows.map((x) => [x.row, x]));
      let mismatches = 0;
      const sample = [["Sheet row", "Field", "Sheet", "App", "Match"]];
      for (const { r, row } of pick) {
        const a = byRow.get(row)!;
        const same = (x: string, y: string | null) => (x || "") === (y ?? "");
        const num = (x: string, y: string | null) => amount(x) === (y == null ? null : String(Number(y)));
        const checks: [string, string, string, boolean][] = [
          ["Mobile", g(r, "mob"), a.mobile ?? `(none) ${a.raw ?? ""}`, (a.raw ?? a.mobile ?? "") === (readMobile(g(r, "mob")).raw ?? a.mobile ?? "")],
          ["Name", g(r, "name"), a.name ?? "", same(g(r, "name"), a.name)],
          ["Source", g(r, "src"), a.source ?? "", same(g(r, "src"), a.source)],
          ["Units", g(r, "units"), a.units ?? "", num(g(r, "units"), a.units)],
          ["Bill", g(r, "bill"), a.bill ?? "", num(g(r, "bill"), a.bill)],
          ["District", g(r, "dist"), a.districtRaw ?? "", same(g(r, "dist"), a.districtRaw)],
          ["Telecaller", g(r, "tc"), a.owner ?? "(none)", (a.owner ?? "") === tcName(g(r, "tc"))],
          ["Stage", g(r, "stage"), a.stage ?? "", same(g(r, "stage"), a.stage)],
          ["WA status", g(r, "wa"), a.wa ?? "", same(g(r, "wa"), a.wa)],
          ["Priority", g(r, "pri"), a.pri ?? "", same(g(r, "pri"), a.pri)],
          ["Segment", g(r, "seg"), a.seg ?? "", same(g(r, "seg"), a.seg)],
        ];
        for (const [f, s, v, ok] of checks) {
          if (!ok) mismatches++;
          sample.push([String(row), f, s, String(v), ok ? "yes" : "NO"]);
        }
      }
      result = { inserted: done.length, skipped: list.length - done.length, removed, actual, sample, mismatches };
      if (DRY) tx.rollback();
    });
  } catch (e) {
    if (!(DRY && e instanceof Error && /rollback/i.test(e.message))) throw e;
  }
  const res = result!;

  // ---------- report ----------
  mkdirSync(OUT, { recursive: true });
  const stamp = `${TODAY}${DRY ? "_dry-run" : ""}`;
  const csv = (name: string, data: string[][]) => writeFileSync(path.join(OUT, `${stamp}_${name}.csv`), "﻿" + Papa.unparse(data));
  csv("mobile_problems", [["Sheet row", "Lead no.", "Mobile as written", "Stage", "What happened"], ...problemRows]);
  csv("unmapped_districts", [["Spelling in sheet", "Rows"], ...[...unmapped.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, String(v)])]);
  csv("sample_check", res.sample);

  const line = (s = "") => console.log(s);
  line(`${DRY ? "DRY RUN (rolled back)" : "MIGRATED"} · migration day ${TODAY} · ${file}`);
  if (res.removed) line(`Removed ${res.removed} leads from the earlier sheet migration (--replace).`);
  line(`Sheet rows ${stats.rows} · blank ${stats.blank} · leads ${list.length} (${stats.repeats} repeat an earlier row's number, kept as their own lead) · without a readable number ${stats.noNumber} · company numbers skipped ${stats.company}`);
  line(`Leads ${res.inserted} written${res.skipped ? ` · ${res.skipped} skipped (already in the app)` : ""}`);
  line();
  line("Sheet stage → rows");
  for (const [k, v] of [...stageRows.entries()].sort((a, b) => b[1] - a[1])) line(`  ${(k || "(blank)").padEnd(28)} ${String(v).padStart(6)}   → ${STAGE_TO_STATUS[k] ?? (DOWNSTREAM.includes(k) ? "Exported to SolarOps" : "New (stage kept as written)")}`);
  line();
  line("Check 1 · app status counts vs mapping");
  let bad = 0;
  for (const s of STATUSES) {
    const e = expected.get(s) ?? 0, a = res.actual.get(s) ?? 0;
    if (!e && !a) continue;
    if (e !== a && !res.skipped) bad++;
    line(`  ${s.padEnd(22)} expected ${String(e).padStart(6)}  in app ${String(a).padStart(6)}  ${e === a ? "OK" : res.skipped ? "(skipped rows)" : "MISMATCH"}`);
  }
  line(`Check 2 · 50 random rows field by field: ${res.mismatches ? `${res.mismatches} mismatches` : "all match"} (see sample_check.csv)`);
  line();
  line(`Appointments: date passed → SolarOps ${stats.apptPast} · no date in the sheet ${stats.apptNoDate}`);
  line(`District spellings not matched: ${unmapped.size} (${[...unmapped.values()].reduce((a, b) => a + b, 0)} rows) → admin review list`);
  if (stats.noTelecaller) line(`Telecaller names not recognised: ${stats.noTelecaller} rows (kept without an owner; the name is in the history)`);
  if (stats.unknownStage) line(`Other sheet stages: ${stats.unknownStage} rows → New, stage kept as written`);
  line(`Report files: ${OUT}`);
  process.exitCode = bad || res.mismatches ? 1 : 0;
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$client.end());
