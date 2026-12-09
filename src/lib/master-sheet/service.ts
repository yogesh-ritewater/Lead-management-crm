// Master sheet: turns the day's raw lead exports into rows for "RS Maha Leads" (columns A:M).
// The file it makes is imported on "Import leads" as it is, and its rows can be pasted under the sheet's last row.
import { inState } from "@/lib/state";
import "server-only";
import { and, eq, inArray, isNull } from "drizzle-orm";
import ExcelJS from "exceljs";
import { batchContacts, db, districts, leads, users } from "@/db";
import { istDate } from "@/lib/day";
import { districtKey } from "@/lib/import/normalize";
import { ImportFileError, readGrid } from "@/lib/import/read-file";
import { convert, SOURCE_LABEL, type Lookups, type MasterRow, type Skipped, type SourceKind } from "./sources";

export type FileSummary = {
  file: string;
  kind: SourceKind | null; // null = not recognised
  label: string;
  total: number;
  leads: number;
  skipped: Skipped[];
  problems: number; // leads without a readable number
  warning: string | null; // e.g. phone numbers rounded by Excel: the file must be downloaded again
};

export type InCrm = MasterRow & { leadId: number; status: string; owner: string | null };

export type MasterSheet = {
  files: FileSummary[];
  fresh: MasterRow[]; // new leads: these go into the master sheet
  inCrm: InCrm[]; // already a lead in the CRM (or the sheet)
  // Numbers rounded by Excel (9.19E+11): lost for good, and most are callers already in the CRM.
  // Left out of the master sheet and the import, so they don't become leads without a number.
  unreadable: MasterRow[];
  repeated: number; // same number twice in the upload: merged into one row
};

// Spellings seen in raw exports, on top of the district names and aliases in the database.
const EXTRA: Record<string, string> = {
  amaravati: "Amravati", amrawati: "Amravati", aurangabad: "Chhatrapati Sambhajinagar", chhsambhajinagar: "Chhatrapati Sambhajinagar",
  chhatrapatisambhajinagar: "Chhatrapati Sambhajinagar", sambhajinagar: "Chhatrapati Sambhajinagar", csn: "Chhatrapati Sambhajinagar",
  ahmednagar: "Ahilyanagar", ahmadnagar: "Ahilyanagar", puna: "Pune", pcmc: "Pune", pimpri: "Pune", pimprichinchwad: "Pune",
  chinchwad: "Pune", gondiya: "Gondia", osmanabad: "Dharashiv", bid: "Beed", navimumbai: "Thane", newmumbai: "Thane", kalyan: "Thane",
  dombivli: "Thane", bhiwandi: "Thane", ulhasnagar: "Thane", badlapur: "Thane", vasaivirar: "Palghar", vasai: "Palghar", virar: "Palghar",
  chandarpur: "Chandrapur", ratanagiri: "Ratnagiri", ratangiri: "Ratnagiri", gadhchiroli: "Gadchiroli", yawatmal: "Yavatmal",
  yavtmal: "Yavatmal", raighad: "Raigad", raigadh: "Raigad", nasik: "Nashik", kohlapur: "Kolhapur", ahilyanager: "Ahilyanagar",
  karad: "Satara", hinganghat: "Wardha", tuljapur: "Dharashiv", pandharpur: "Solapur", ballarpur: "Chandrapur", mehkar: "Buldhana",
  deolali: "Nashik", malegaon: "Nashik", ichalkaranji: "Kolhapur", baramati: "Pune", barshi: "Solapur", latur: "Latur",
  // towns and talukas seen in VocalLabs / WhatsApp exports
  hadapsar: "Pune", kharadi: "Pune", junnar: "Pune", lonikalbhor: "Pune", lonikarbhar: "Pune", sinnar: "Nashik", surgana: "Nashik",
  pusad: "Yavatmal", shegaon: "Buldhana", mahad: "Raigad", pen: "Raigad", taloja: "Raigad", kharghar: "Raigad", panvel: "Raigad",
  ramtek: "Nagpur", paratwada: "Amravati", achalpur: "Amravati", wada: "Palghar", patur: "Akola", airoli: "Thane", rabale: "Thane",
  murbad: "Thane", morbad: "Thane", shahapur: "Thane", ambernath: "Thane", mirabhayandar: "Thane", bhayandar: "Thane",
  // "Mumbai" alone is left as written: it can be Mumbai City or Mumbai Suburban.
};

async function lookups(source: string): Promise<Omit<Lookups, "batchInfo"> & { loadBatch: (m: string[]) => Promise<Lookups["batchInfo"]> }> {
  const all = await db.select({ name: districts.name, aliases: districts.aliases }).from(districts).where(await inState(districts.stateId));
  const byKey = new Map<string, string>();
  for (const d of all) {
    byKey.set(districtKey(d.name), d.name);
    for (const a of d.aliases) byKey.set(districtKey(a), d.name);
  }
  const names = new Set(all.map((d) => d.name));
  for (const [k, name] of Object.entries(EXTRA)) if (!byKey.has(k) && names.has(name)) byKey.set(k, name);
  return {
    district: (place) => (place ? (byKey.get(districtKey(place)) ?? null) : null),
    source,
    today: istDate(),
    loadBatch: async (m) => {
      const info: Lookups["batchInfo"] = new Map();
      for (let i = 0; i < m.length; i += 5000) {
        const got = await db
          .select({ mobile: batchContacts.mobile, units: batchContacts.units, bill: batchContacts.billAmt, name: batchContacts.consumerName })
          .from(batchContacts)
          .where(inArray(batchContacts.mobile, m.slice(i, i + 5000)));
        for (const b of got) info.set(b.mobile, { units: b.units ?? "", bill: b.bill ?? "", name: b.name ?? "" });
      }
      return info;
    },
  };
}

/** Phones in a grid (any 10-digit run), used to fetch batch units/bill before converting. */
function phonesIn(grid: unknown[][]): string[] {
  const out = new Set<string>();
  for (const r of grid) for (const c of r) for (const m of String(c ?? "").matchAll(/(?<!\d)(?:91)?([6-9]\d{9})(?!\d)/g)) out.add(m[1]);
  return [...out];
}

/** Merges a later row for the same number into the first: fills blanks, keeps the earliest lead date. */
function merge(a: MasterRow, b: MasterRow) {
  for (const k of ["priority", "waStatus", "consumerName", "electricityConsumerNo", "firstName", "district", "address", "units", "billAmount"] as const)
    if (!a[k] && b[k]) a[k] = b[k];
  if (b.priority === "WARM") a.priority = "WARM";
  if (b.leadDate < a.leadDate) a.leadDate = b.leadDate;
  if (!a.note.includes(b.note)) a.note += ` + ${b.note}`;
}

/** A CSV opened and saved in Excel turns 919876543210 into 9.19877E+11: the number is lost for good. */
const isRounded = (r: MasterRow) => !r.key && /^\d(\.\d+)?e\+?\d+$/i.test(r.mobile.trim());

export async function buildMasterSheet(files: File[], source: string): Promise<MasterSheet> {
  if (!files.length) throw new ImportFileError("Choose at least one file.");
  const grids = await Promise.all(files.map(async (f) => ({ name: f.name, grid: await readGrid(f) })));
  const L0 = await lookups(source);
  const batchInfo = await L0.loadBatch(grids.flatMap((g) => phonesIn(g.grid)));
  const L: Lookups = { district: L0.district, source, today: L0.today, batchInfo };

  const summaries: FileSummary[] = [];
  const byKey = new Map<string, MasterRow>();
  const noNumber: MasterRow[] = [];
  const unreadable: MasterRow[] = [];
  let repeated = 0;
  for (const { name, grid } of grids) {
    const c = convert(grid, name, L);
    if (!c) {
      summaries.push({ file: name, kind: null, label: "Not recognised: no phone / mobile column", total: 0, leads: 0, skipped: [], problems: 0, warning: null });
      continue;
    }
    const rounded = c.rows.filter(isRounded).length;
    const warning = rounded
      ? `${rounded} phone number${rounded === 1 ? " was" : "s were"} rounded by Excel (e.g. 9.19E+11) and can't be read, so ${rounded === 1 ? "it is" : "they are"} left out. Download this file again from the platform and upload it without opening it in Excel.`
      : null;
    // Leads counts only rows that go on; "problems" only the kept ones without a number (rounded ones are left out).
    summaries.push({ file: name, kind: c.kind, label: SOURCE_LABEL[c.kind], total: c.total, leads: c.rows.length - rounded, skipped: c.skipped, problems: c.problems - rounded, warning });
    for (const r of c.rows) {
      if (isRounded(r)) { unreadable.push(r); continue; }
      if (!r.key) { noNumber.push(r); continue; }
      const first = byKey.get(r.key);
      if (first) { merge(first, r); repeated++; }
      else byKey.set(r.key, r);
    }
  }

  // Numbers already in the CRM (the sheet was migrated into it, so this also means "already in the sheet").
  const keys = [...byKey.keys()];
  const found = new Map<string, { id: number; status: string; owner: string | null }>();
  for (let i = 0; i < keys.length; i += 5000) {
    const got = await db
      .select({ id: leads.id, mobile: leads.mobile, status: leads.status, owner: users.name })
      .from(leads)
      .leftJoin(users, eq(users.id, leads.ownerId))
      .where(and(inArray(leads.mobile, keys.slice(i, i + 5000)), isNull(leads.repeatOf)));
    for (const f of got) if (f.mobile) found.set(f.mobile, f);
  }
  const fresh: MasterRow[] = [];
  const inCrm: InCrm[] = [];
  for (const r of byKey.values()) {
    const f = found.get(r.key);
    if (f) inCrm.push({ ...r, leadId: f.id, status: f.status, owner: f.owner });
    else fresh.push(r);
  }
  const order = (a: MasterRow, b: MasterRow) => a.leadDate.localeCompare(b.leadDate) || a.leadSource.localeCompare(b.leadSource);
  fresh.push(...noNumber); // kept: the import saves them under "Needs a number"
  fresh.sort(order);
  inCrm.sort(order);
  unreadable.sort(order);
  return { files: summaries, fresh, inCrm, unreadable, repeated };
}

// ---------- the .xlsx ----------
/** Column A:M headers exactly as in "RS Maha Leads" row 3 (B is blank there; named here so the import reads it). */
export const MASTER_HEADERS = [
  "Lead ID", "Lead Date", "Lead Source", "Priority", "WA Status", "Consumer Name", "Electricity Consumer No ", "First Name",
  "MOBILE", "District", "Address", "Units", "Bill Amt (₹)",
];
const dmy = (d: string) => d.split("-").reverse().join("-");
const asNumber = (v: string) => (/^\d+(\.\d+)?$/.test(v) ? Number(v) : v);
const toCells = (r: MasterRow) => [
  "", dmy(r.leadDate), r.leadSource, r.priority, r.waStatus, r.consumerName, r.electricityConsumerNo, r.firstName,
  r.mobile, r.district, r.address, asNumber(r.units), asNumber(r.billAmount),
];

export async function masterSheetXlsx(m: MasterSheet): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Rite Solar Lead CRM";
  const head = (ws: ExcelJS.Worksheet, title: string, extra: string[] = []) => {
    ws.addRow([title]).font = { bold: true, size: 13 };
    ws.addRow(["Auto Filled From Campaign Import"]).font = { italic: true, color: { argb: "FF71717A" } };
    const h = ws.addRow([...MASTER_HEADERS, ...extra]);
    h.font = { bold: true };
    h.eachCell((c) => (c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEF3C7" } }));
    ws.views = [{ state: "frozen", ySplit: 3 }];
    ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3, column: MASTER_HEADERS.length + extra.length } };
    const widths = [9, 11, 11, 9, 9, 26, 14, 14, 24, 18, 22, 8, 10, 12, 14, 18, 30];
    ws.columns.forEach((c, i) => (c.width = widths[i] ?? 14));
    ws.getColumn(9).numFmt = "@"; // mobile stays text
  };

  const ws = wb.addWorksheet("New leads");
  head(ws, `RITE SOLAR — MASTER SHEET  |  ${m.fresh.length} new leads  |  made ${dmy(istDate())}`);
  for (const r of m.fresh) ws.addRow(toCells(r));

  const dup = wb.addWorksheet("Already in CRM");
  head(dup, `Already in the CRM / sheet: ${m.inCrm.length} (not to be added again)`, ["CRM Lead ID", "Status", "Telecaller", "Why a lead"]);
  for (const r of m.inCrm) dup.addRow([...toCells(r), r.leadId, r.status, r.owner ?? "Unassigned", r.note]);

  if (m.unreadable.length) {
    const bad = wb.addWorksheet("Unreadable numbers");
    head(bad, `Numbers rounded by Excel: ${m.unreadable.length} (not imported: download the raw file again)`, ["File", "Why a lead"]);
    for (const r of m.unreadable) bad.addRow([...toCells(r), r.file, r.note]);
  }

  const sum = wb.addWorksheet("Files");
  sum.addRow(["File", "Type", "Rows", "Leads", "Skipped", "No readable number"]).font = { bold: true };
  for (const f of m.files)
    sum.addRow([f.file, f.label, f.total, f.leads, f.skipped.map((s) => `${s.reason}: ${s.count}`).join(", "), f.problems]);
  sum.columns.forEach((c, i) => (c.width = [40, 32, 8, 8, 50, 10][i]));

  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** "Master sheet 07-12-2026.xlsx" */
export const masterSheetFileName = () => `Master sheet ${dmy(istDate())}.xlsx`;

/** The files and fallback source posted by the Master sheet page. */
export function readMasterForm(form: FormData) {
  const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  if (!files.length) throw new ImportFileError("Choose the raw export files first.");
  const source = String(form.get("source") ?? "").trim();
  return { files, source };
}
