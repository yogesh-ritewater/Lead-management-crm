// One-time move of the Google Sheet tab "RS Maha Leads" into the app (spec section 10).
//
// Input is a downloaded copy of the tab, never the live sheet:
//   - .xlsx or .csv download of the tab (columns A:AK, header row found by its "MOBILE" column), or
//   - .json: an array of rows (columns A:AK) taken from row 4 down.
//
// Run:  npm run migrate:sheet -- <file> [--dry-run] [--today YYYY-MM-DD]
//   --dry-run     does everything in a transaction, runs the checks, then rolls back.
//   --today       migration day (default: today in IST); next-call dates are spread from it.
//   --notes-only  for leads already migrated: only adds the field expert / SolarOps columns (X:AK)
//                 as a history note, once per sheet row. Running it again adds nothing.
//
// Writes a report to migration-output/ (gitignored: it holds customer data).
import "dotenv/config";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import Papa from "papaparse";
import { and, eq, inArray, isNull, like, sql } from "drizzle-orm";
import { appointments, db, districts, imports, leadEvents, leads, users } from "@/db";
import { addWorkDays, istDate, istDayStart } from "@/lib/day";
import { districtKey, readMobile } from "@/lib/import/normalize";

// ---------- arguments ----------
const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--"));
const DRY = args.includes("--dry-run");
const NOTES_ONLY = args.includes("--notes-only");
const todayArg = args[args.indexOf("--today") + 1];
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
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v ?? "").trim();
};

// ---------- reading the download ----------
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
  return { rows: grid.slice(header + 1).filter((r) => r.some((c) => String(c ?? "").trim() !== "")), firstRow: header + 2 };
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
const addDays = (s: string, n: number) => new Date(Date.parse(`${s}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const addMonths = (s: string, n: number) => {
  const d = new Date(`${s}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
};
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
const wa = (v: string) => {
  const s = v.toLowerCase();
  if (!s || s === "—" || s === "-") return null;
  if (/sent|read|replied/.test(s)) return "WA Sent";
  if (s.includes("consent")) return "Consented";
  if (s.startsWith("yes")) return "Yes";
  return "No";
};
const pri = (v: string) => {
  const s = v.toLowerCase();
  return /hot|high/.test(s) ? "Hot" : s.includes("warm") || /int|positive/.test(s) ? "Warm" : s.includes("low") || s.includes("cold") ? "Cold" : null;
};
const amount = (v: string) => {
  const n = parseFloat(v.replace(/[^\d.]/g, ""));
  return Number.isFinite(n) ? String(n) : null;
};
type Outcome = "No answer" | "Busy" | "Switched off" | "Call back later" | "Wrong number" | "Not eligible" | "Already installed" | "Not interested" | "Appointment booked";
/** Common remark phrases → last outcome (spec 10). */
function outcomeOf(rem: string): Outcome | null {
  const s = rem.toLowerCase();
  if (!s) return null;
  if (/not\s*ans|no\s*ans|not\s*answ|call\s*cut|nr\b/.test(s)) return "No answer";
  if (/busy/.test(s)) return "Busy";
  if (/switch|out\s*of\s*(service|network|coverage)|not\s*reachable/.test(s)) return "Switched off";
  if (/call\s*b?ac?k|cal\s*back|call\s*later|call\s*next|tomor|after/.test(s)) return "Call back later";
  if (/wrong|invalid/.test(s)) return "Wrong number";
  if (/eligib|elgib|eilgib|rented|rent\b|construction|bill.*low|low bill/.test(s)) return "Not eligible";
  if (/install/.test(s)) return "Already installed";
  if (/not\s*req|not\s*int|tata|waa?r|warri|adani|another|other company/.test(s)) return "Not interested";
  return null;
}
const WD = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
/** A callback date written in the remarks ("After 1 month call back", "30-05-26 CALL BACK"). */
function remarkDate(rem: string, base: string): string {
  const s = rem.toLowerCase();
  if (!s || !base) return "";
  let m: RegExpMatchArray | null;
  if ((m = s.match(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/))) { const d = pd(m[0]); if (d) return d; }
  if ((m = s.match(/(\d+)\s*months?/))) return addMonths(base, +m[1]);
  if (/\bmonth/.test(s)) return addMonths(base, 1);
  if ((m = s.match(/(\d+)\s*weeks?/))) return addDays(base, 7 * +m[1]);
  if (/next\s*week/.test(s)) return addDays(base, 7);
  if ((m = s.match(/(\d+)\s*days?/))) return addDays(base, +m[1]);
  if (/tom+[ao]r+ow/.test(s)) return addDays(base, 1);
  for (let i = 0; i < 7; i++)
    if (s.includes(WD[i])) {
      let d = addDays(base, 1);
      while (new Date(`${d}T00:00:00Z`).getUTCDay() !== i) d = addDays(d, 1);
      return d;
    }
  return "";
}

type Status = "New" | "In progress" | "Callback scheduled" | "Appointment booked" | "Exported to SolarOps" | "Not interested" | "Already installed" | "Duplicate";
const RANK: Record<Status, number> = { "Exported to SolarOps": 7, "Appointment booked": 6, "Callback scheduled": 5, "In progress": 4, New: 3, "Already installed": 2, "Not interested": 1, Duplicate: 0 };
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
  status: Status; owner: string; nextCallAt: Date | null; attempts: number; lastOutcome: Outcome | null; lastCalledAt: Date | null;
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

  // Reference data from the database
  const dRows = await db.select().from(districts);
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
  const [{ n: existing }] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(leads);

  const stats = { rows: rows.length, invalid: 0, recovered: 0, company: 0, merged: 0, cbFromRemarks: 0, cbSpread: 0, apptNoDate: 0, apptPast: 0, unknownStage: 0, callbackNoOwner: 0 };
  const invalidRows: string[][] = [];
  const unmapped = new Map<string, number>();
  const stageRows = new Map<string, number>();
  const byMobile = new Map<string, M>();
  let spreadProg = 0, spreadCb = 0;

  rows.forEach((r, i) => {
    const sheetRow = i + firstRow;
    if (!r.some((c) => String(c ?? "").trim() !== "")) return; // blank row
    const stage = g(r, "stage");
    stageRows.set(stage, (stageRows.get(stage) ?? 0) + 1);
    // Nothing is dropped: a number that can't be read is kept as "needs a valid number" (mobile null).
    const m = readMobile(g(r, "mob"));
    if (m.company) { stats.company++; invalidRows.push([String(sheetRow), g(r, "id"), g(r, "mob"), stage, "Company's own number: not a lead, skipped"]); return; }
    const mob = m.mobile;
    if (!mob) { stats.invalid++; invalidRows.push([String(sheetRow), g(r, "id"), g(r, "mob"), stage, `${m.problem}: kept, needs a valid number`]); }
    else if (m.raw) { stats.recovered++; invalidRows.push([String(sheetRow), g(r, "id"), g(r, "mob"), stage, `Read as ${mob}${m.others.length ? ` (also ${m.others.join(", ")})` : ""}`]); }
    const key = mob ?? `row ${sheetRow}`; // rows without a number are never merged

    const owner = tcName(g(r, "tc"));
    const calledDay = (() => { const c = pd(g(r, "called")); return c && c <= TODAY ? c : ""; })();
    let leadDate = pd(g(r, "ldate"));
    if (!leadDate || leadDate > TODAY) leadDate = calledDay || "";
    const rem = g(r, "rem");
    const rawDist = g(r, "dist");
    let districtId: number | null = null;
    if (rawDist && rawDist !== "-" && rawDist !== "—") {
      districtId = dByKey.get(districtKey(rawDist)) ?? null;
      if (!districtId) unmapped.set(rawDist, (unmapped.get(rawDist) ?? 0) + 1);
    }
    const seg = g(r, "seg");
    const L: M = {
      row: sheetRow, no: g(r, "id"), stage, mobile: mob, key, mobileRaw: m.raw, otherMobiles: m.others.join(", ") || null,
      consumerName: g(r, "name") || null, firstName: g(r, "first") || null, electricityConsumerNo: g(r, "cno") || null,
      districtId, districtRaw: districtId ? null : rawDist || null, address: g(r, "addr") || null,
      units: amount(g(r, "units")), billAmount: amount(g(r, "bill")), leadSource: g(r, "src") || null, leadDate: leadDate || null,
      waStatus: wa(g(r, "wa")), priority: pri(g(r, "pri")),
      segment: !seg ? null : /c&i|commercial|industrial/i.test(seg) ? "C&I" : /rwa|society/i.test(seg) ? "RWA" : "Residential",
      status: "New", owner: "", nextCallAt: now, attempts: calledDay ? 1 : 0, lastOutcome: null,
      lastCalledAt: calledDay ? at(calledDay, 12) : null, appt: null, notes: [],
    };
    const base = calledDay || leadDate || TODAY;
    L.notes.push({
      at: at(base, 12),
      byOwner: true,
      text: `From the Google Sheet: ${calledDay ? `called on ${dmy(calledDay)} · ` : ""}stage "${stage || "(blank)"}"${owner ? ` · ${owner}` : ""}${rem ? ` · remarks: "${rem}"` : ""}${g(r, "fe") ? ` · field expert ${g(r, "fe")}` : ""}`,
    });
    const later = laterNote(r);
    if (later) L.notes.push({ at: at(base, 13), byOwner: false, text: later });
    const sys = (text: string) => L.notes.push({ at: now, text: `Migration: ${text}`, byOwner: false });

    if (stage === "Assigned") {
      if (calledDay) {
        L.status = "In progress";
        L.owner = owner;
        L.lastOutcome = outcomeOf(rem);
        const d = addWorkDays(TODAY, spreadProg++ % 10);
        L.nextCallAt = at(d);
        sys(`next call ${dmy(d)} (called-before leads spread over the first 10 working days)`);
      } else {
        sys("never called: sent to Unassigned for Assign today");
      }
    } else if (stage === "") {
      sys("no stage in the sheet: sent to Unassigned");
    } else if (stage === "Interested - Call Later") {
      L.status = "Callback scheduled";
      L.owner = owner;
      L.lastOutcome = "Call back later";
      const d = remarkDate(rem, base);
      if (d && d >= TODAY) {
        L.nextCallAt = at(d);
        stats.cbFromRemarks++;
        sys(`callback date ${dmy(d)} read from the remarks`);
      } else {
        const s = addWorkDays(TODAY, spreadCb++ % 5);
        L.nextCallAt = at(s);
        stats.cbSpread++;
        sys(`callback set to ${dmy(s)} (${d ? `the remarks date ${dmy(d)} has passed` : "no date in the remarks"}; spread over the first 5 working days)`);
      }
      if (!owner) stats.callbackNoOwner++;
    } else if (stage === "Appointment Fixed" || DOWNSTREAM.includes(stage)) {
      const ad = pd(g(r, "resched")) || pd(g(r, "survey"));
      L.owner = owner;
      L.lastOutcome = "Appointment booked";
      L.nextCallAt = null;
      const appt = (exported: boolean) => ({
        date: ad, slot: g(r, "vtime") || "—", address: L.address ?? rawDist ?? "—", segment: L.segment ?? "Residential", exported,
      });
      if (DOWNSTREAM.includes(stage)) {
        L.status = "Exported to SolarOps";
        if (ad) L.appt = appt(true);
        sys(`sheet stage "${stage}": already with SolarOps (history only)`);
      } else if (!ad) {
        // Booked without a date: put it back in the owner's list to confirm the date (an open lead needs a next call).
        L.status = "Callback scheduled";
        const s = addWorkDays(TODAY, spreadCb++ % 5);
        L.nextCallAt = at(s);
        stats.apptNoDate++;
        sys(`appointment has no date in the sheet: call to confirm the date (callback ${dmy(s)})`);
      } else if (ad < TODAY) {
        L.status = "Exported to SolarOps";
        L.appt = appt(true);
        stats.apptPast++;
        sys(`appointment ${dmy(ad)} has passed: treated as already in SolarOps`);
      } else {
        L.status = "Appointment booked";
        L.appt = appt(false);
      }
    } else if (stage === "Lost / Not Interested") {
      L.status = "Not interested";
      L.lastOutcome = "Not interested";
      L.owner = owner;
      L.nextCallAt = null;
    } else if (stage === "Already Installed") {
      L.status = "Already installed";
      L.lastOutcome = "Already installed";
      L.owner = owner;
      L.nextCallAt = null;
    } else if (stage === "Duplicates") {
      L.status = "Duplicate";
      L.nextCallAt = null;
    } else {
      stats.unknownStage++;
      sys(`unknown sheet stage "${stage}": sent to Unassigned`);
    }

    if (!mob) {
      sys(`mobile in the sheet could not be read (${m.problem}): "${m.raw ?? ""}". Fix it on the lead page.`);
      // Nobody can call it yet: open leads wait under Unassigned → Needs a number, then join the unassigned leads.
      if (["New", "In progress", "Callback scheduled"].includes(L.status)) {
        if (L.owner) sys(`was with ${L.owner} in the sheet; kept unassigned until the number is fixed`);
        L.status = "New";
        L.owner = "";
      }
    }

    // Same mobile twice: keep the most advanced status and every remark.
    const ex = byMobile.get(key);
    if (!ex) return void byMobile.set(key, L);
    stats.merged++;
    const keep = RANK[L.status] > RANK[ex.status] ? L : ex;
    const drop = keep === L ? ex : L;
    keep.notes.push(...drop.notes.filter((x) => x.byOwner), { at: now, byOwner: false, text: `Migration: merged duplicate sheet row ${drop.row}${drop.no ? ` (${drop.no})` : ""}, stage "${drop.stage || "blank"}"` });
    byMobile.set(key, keep);
  });

  const list = [...byMobile.values()].sort((a, b) => a.row - b.row);
  const expected = new Map<string, number>();
  for (const L of list) expected.set(L.status, (expected.get(L.status) ?? 0) + 1);

  // ---------- write ----------
  let result: { inserted: number; skipped: number; actual: Map<string, number>; sample: string[][]; mismatches: number } | null = null;
  try {
    await db.transaction(async (tx) => {
      const [imp] = await tx
        .insert(imports)
        .values({ fileName: `Google Sheet "RS Maha Leads" (${path.basename(file!)})`, source: "Sheet migration", uploadedBy: admin.id, rowsTotal: rows.length, rowsInvalid: stats.company, rowsDuplicate: stats.merged })
        .returning({ id: imports.id });

      // Rows without a number have nothing unique to match on: a rerun recognises them by sheet row.
      const before = await tx
        .select({ v: leadEvents.newValue })
        .from(leadEvents)
        .innerJoin(leads, eq(leads.id, leadEvents.leadId))
        .where(and(isNull(leads.mobile), eq(leadEvents.type, "created"), like(leadEvents.newValue, 'Google Sheet "RS Maha Leads", row %')));
      const rowsIn = new Set(before.map((b) => `row ${/row (\d+)/.exec(b.v ?? "")?.[1]}`));
      const toWrite = list.filter((L) => L.mobile || !rowsIn.has(L.key));

      const idByKey = new Map<string, number>();
      const values = (L: M) => ({
              mobile: L.mobile, mobileRaw: L.mobileRaw, otherMobiles: L.otherMobiles, consumerName: L.consumerName, firstName: L.firstName, electricityConsumerNo: L.electricityConsumerNo,
              districtId: L.districtId, districtRaw: L.districtRaw, address: L.address, units: L.units, billAmount: L.billAmount,
              leadSource: L.leadSource, leadDate: L.leadDate, waStatus: L.waStatus, priority: L.priority, segment: L.segment,
              status: L.status, ownerId: L.owner ? tcIds.get(L.owner)! : null, assignedAt: L.owner ? now : null,
              nextCallAt: L.nextCallAt, attempts: L.attempts, lastOutcome: L.lastOutcome, lastCalledAt: L.lastCalledAt, importId: imp.id,
              // Called in the sheet on migration day: already handled, so not left "waiting for Mark as done".
              ...(L.lastCalledAt && istDate(L.lastCalledAt) === TODAY && L.owner ? { doneOn: TODAY, doneBy: tcIds.get(L.owner)! } : {}),
      });
      const withNumber = toWrite.filter((L) => L.mobile);
      for (let i = 0; i < withNumber.length; i += 1000) {
        const got = await tx
          .insert(leads)
          .values(withNumber.slice(i, i + 1000).map(values))
          .onConflictDoNothing({ target: leads.mobile })
          .returning({ id: leads.id, mobile: leads.mobile });
        for (const x of got) idByKey.set(x.mobile!, x.id);
      }
      for (const L of toWrite.filter((L) => !L.mobile)) {
        const [x] = await tx.insert(leads).values(values(L)).returning({ id: leads.id });
        idByKey.set(L.key, x.id);
      }
      const done = list.filter((L) => idByKey.has(L.key));
      await tx.update(imports).set({ rowsNew: done.length }).where(eq(imports.id, imp.id));

      const events: (typeof leadEvents.$inferInsert)[] = [];
      for (const L of done) {
        const id = idByKey.get(L.key)!;
        const ownerId = L.owner ? tcIds.get(L.owner)! : null;
        events.push({ leadId: id, userId: admin.id, at: L.leadDate ? at(L.leadDate) : now, type: "created", newValue: `Google Sheet "RS Maha Leads", row ${L.row}${L.no ? ` (${L.no})` : ""}` });
        if (ownerId) events.push({ leadId: id, userId: null, at: now, type: "assigned", newValue: String(ownerId) });
        for (const x of L.notes) events.push({ leadId: id, userId: x.byOwner ? ownerId : null, at: x.at, type: "edited", newValue: x.text });
      }
      for (let i = 0; i < events.length; i += 2000) await tx.insert(leadEvents).values(events.slice(i, i + 2000));

      const appts = done.filter((L) => L.appt).map((L) => ({
        leadId: idByKey.get(L.key)!, bookedBy: L.owner ? tcIds.get(L.owner)! : admin.id, apptDate: L.appt!.date, timeSlot: L.appt!.slot,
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
      const mobOf = (r: Row) => readMobile(g(r, "mob")).mobile;
      const pool = rows.map((r, i) => ({ r, row: i + firstRow })).filter(({ r }) => { const m = mobOf(r); return !!m && idByKey.has(m); });
      const pick = pool.sort(() => Math.random() - 0.5).slice(0, 50);
      const dbRows = await tx
        .select({ mobile: leads.mobile, name: leads.consumerName, source: leads.leadSource, units: leads.units, bill: leads.billAmount, district: districts.name, districtRaw: leads.districtRaw, owner: users.name, status: leads.status })
        .from(leads)
        .leftJoin(districts, eq(districts.id, leads.districtId))
        .leftJoin(users, eq(users.id, leads.ownerId))
        .where(inArray(leads.mobile, pick.map(({ r }) => mobOf(r)!)));
      const byMob = new Map(dbRows.map((x) => [x.mobile, x]));
      let mismatches = 0;
      const sample = [["Sheet row", "Field", "Sheet", "App", "Match"]];
      for (const { r, row } of pick) {
        const mob = mobOf(r)!;
        const a = byMob.get(mob)!;
        const merged = list.find((L) => L.mobile === mob)!.row !== row;
        const checks: [string, string, string, boolean][] = [
          ["Mobile", g(r, "mob"), a.mobile ?? "", true],
          ["Name", g(r, "name"), a.name ?? "", (g(r, "name") || "") === (a.name ?? "") || merged],
          ["Source", g(r, "src"), a.source ?? "", (g(r, "src") || "") === (a.source ?? "") || merged],
          ["Units", g(r, "units"), a.units ?? "", amount(g(r, "units")) === (a.units == null ? null : String(Number(a.units))) || merged],
          ["Bill", g(r, "bill"), a.bill ?? "", amount(g(r, "bill")) === (a.bill == null ? null : String(Number(a.bill))) || merged],
          ["District", g(r, "dist"), a.district ?? `${a.districtRaw ?? ""} (unmapped)`, true],
          ["Telecaller", g(r, "tc"), a.owner ?? "(unassigned)", !a.owner || a.owner === tcName(g(r, "tc")) || merged],
          ["Stage → status", g(r, "stage"), a.status, true],
        ];
        for (const [f, s, v, ok] of checks) {
          if (!ok) mismatches++;
          sample.push([String(row), f, s, String(v), ok ? (merged ? "merged row" : "yes") : "NO"]);
        }
      }
      result = { inserted: done.length, skipped: list.length - done.length, actual, sample, mismatches };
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
  csv("mobile_problems", [["Sheet row", "Lead no.", "Mobile as written", "Stage", "What happened"], ...invalidRows]);
  csv("unmapped_districts", [["Spelling in sheet", "Rows"], ...[...unmapped.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, String(v)])]);
  csv("sample_check", res.sample);

  const line = (s = "") => console.log(s);
  line(`${DRY ? "DRY RUN (rolled back)" : "MIGRATED"} · migration day ${TODAY} · ${file}`);
  if (existing) line(`Note: the database already had ${existing} leads; numbers already there were skipped.`);
  line(`Sheet rows ${stats.rows} · numbers fixed on reading ${stats.recovered} · kept without a valid number ${stats.invalid} · company numbers skipped ${stats.company} · merged duplicates ${stats.merged}`);
  line(`Leads ${res.inserted} written${res.skipped ? ` · ${res.skipped} skipped (mobile already in the app)` : ""}`);
  line();
  line("Sheet stage → rows");
  for (const [k, v] of [...stageRows.entries()].sort((a, b) => b[1] - a[1])) line(`  ${(k || "(blank)").padEnd(28)} ${String(v).padStart(6)}   → ${STAGE_TO_STATUS[k] ?? (DOWNSTREAM.includes(k) ? "Exported to SolarOps" : "New (unknown stage)")}`);
  line();
  line("Check 1 · app status counts vs mapping");
  let bad = 0;
  for (const s of Object.keys(RANK)) {
    const e = expected.get(s) ?? 0, a = res.actual.get(s) ?? 0;
    if (!e && !a) continue;
    if (e !== a && !res.skipped) bad++;
    line(`  ${s.padEnd(22)} expected ${String(e).padStart(6)}  in app ${String(a).padStart(6)}  ${e === a ? "OK" : res.skipped ? "(skipped rows)" : "MISMATCH"}`);
  }
  line(`Check 2 · 50 random rows field by field: ${res.mismatches ? `${res.mismatches} mismatches` : "all match"} (see sample_check.csv)`);
  line();
  line(`Callbacks: date from remarks ${stats.cbFromRemarks} · spread over 5 days ${stats.cbSpread} · without a telecaller ${stats.callbackNoOwner}`);
  line(`Appointments: date passed → SolarOps ${stats.apptPast} · no date → callback to confirm ${stats.apptNoDate}`);
  line(`District spellings not matched: ${unmapped.size} (${[...unmapped.values()].reduce((a, b) => a + b, 0)} rows) → admin review list`);
  if (stats.unknownStage) line(`Unknown sheet stages: ${stats.unknownStage} rows → Unassigned`);
  line(`Report files: ${OUT}`);
  process.exitCode = bad || res.mismatches ? 1 : 0;
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$client.end());
