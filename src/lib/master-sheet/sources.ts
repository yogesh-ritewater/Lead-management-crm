// Raw lead exports → master-sheet rows (the "Auto Filled From Campaign Import" columns A:M of "RS Maha Leads").
// Each export is recognised by its header row. The lead rules copy what the team did by hand in the sheet,
// checked on 7 Dec 2026 against the 3–4 Dec exports:
//   - VocalLabs call analytics (inbound AI line): every caller except those marked not interested
//     (user_interest = false: electricity-board calls, wrong numbers). WARM when interested. Source "Inbound".
//   - Raya campaign (outbound AI calls for one district): positive sentiment, conversation completed, WhatsApp sent
//     or a callback. Only unanswered calls and calls that ended with none of these are left out. Source "Raya".
//   The user's rule (7 Dec 2026): never leave out a positive lead; a few negative ones getting in is acceptable.
//   On the 2–4 Dec exports every positive Raya contact also had conversation_completed = true.
//   - WhatsApp chat export: every chat is a lead; a Meta form fill is "MetaAdvt", anything else "Whatsapp".
//   - Any other file with a phone column (Website, FE, Meta lead-form download, a master sheet): every row is a
//     lead. Columns are found by their usual names; the source comes from the file's own column, else its
//     file name ("website", "FE", "meta"…), else the source picked on the page.
import { readLeadSource, readMobile } from "@/lib/import/normalize";

export type SourceKind = "vocallabs" | "raya" | "whatsapp" | "generic";

export const SOURCE_LABEL: Record<SourceKind, string> = {
  vocallabs: "VocalLabs call analytics",
  raya: "Raya campaign",
  whatsapp: "WhatsApp chat export",
  generic: "Lead file (Website, FE, Meta form, master sheet…)",
};

/** One master-sheet row, columns A:M. Values are written as text, exactly as they go into the sheet. */
export type MasterRow = {
  leadDate: string; // YYYY-MM-DD
  leadSource: string;
  priority: string;
  waStatus: string;
  consumerName: string;
  electricityConsumerNo: string;
  firstName: string;
  mobile: string; // 10 digits, or "98xxxxxxxx / 97xxxxxxxx" when the contact gave a second number
  district: string; // district name when recognised, otherwise the place as written
  address: string;
  units: string;
  billAmount: string;
  // not written to A:M: used for the preview and the dedupe
  key: string; // first 10-digit mobile
  file: string;
  note: string; // why the row is a lead (shown in the preview)
};

export type Skipped = { reason: string; count: number };

export type Converted = { kind: SourceKind; rows: MasterRow[]; total: number; skipped: Skipped[]; problems: number };

/** Lookups the converters need from the database. */
export type Lookups = {
  /** Place as written → district name, or null. */
  district: (place: string) => string | null;
  /** Source picked on the page for files that don't say their source. */
  source: string;
  /** Units and bill from the calling batch file the number was in. */
  batchInfo: Map<string, { units: string; bill: string; name: string }>;
  today: string;
};

const key = (v: unknown) =>
  String(v ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
const s = (v: unknown) => (v == null ? "" : String(v).trim());
const isNull = (v: string) => !v || /^(null|none|undefined|nan|-)$/i.test(v);
const clean = (v: unknown) => (isNull(s(v)) ? "" : s(v));
const yes = (v: unknown) => /^(true|yes|1)$/i.test(s(v));

/** Header row → column index by normalised name. */
function columns(header: unknown[]) {
  const m = new Map<string, number>();
  header.forEach((h, i) => {
    const k = key(h);
    if (k && !m.has(k)) m.set(k, i);
  });
  return m;
}

/** Recognises the export from its header row (looks at the first 15 rows). */
export function detect(grid: unknown[][]): { kind: SourceKind; headerIdx: number } | null {
  for (let i = 0; i < Math.min(15, grid.length); i++) {
    const c = columns(grid[i] ?? []);
    if (c.has("callid") && c.has("phonefrom") && c.has("prospectname")) return { kind: "vocallabs", headerIdx: i };
    if (c.has("contactid") && c.has("contactphone") && c.has("conversationcompleted")) return { kind: "raya", headerIdx: i };
    if (c.has("consumermobilenumber") && c.has("chatsmessages")) return { kind: "whatsapp", headerIdx: i };
    if (PHONE.some((k) => c.has(k))) return { kind: "generic", headerIdx: i };
  }
  return null;
}

// ---------- dates ----------
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (y: number, m: number, d: number) => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : "";
};

/** "2026-12-04 (12:33:10 AM)", "2026-12-03 18:44:43 IST", "05-12-2026 16:47", Date → YYYY-MM-DD. */
function textDate(v: unknown): string {
  if (v instanceof Date) return isNaN(v.getTime()) ? "" : v.toISOString().slice(0, 10);
  const t = s(v);
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return ymd(+m[1], +m[2], +m[3]);
  m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (m) return ymd(+m[3], +m[2], +m[1]);
  return "";
}

/**
 * WhatsApp export dates. Text cells are dd-mm-yyyy. Number cells are Excel serials typed dd-mm but stored mm-dd
 * (46154.70 is "12 May 2026" for a chat from 5 Dec 2026: the same swap the sheet migration found), so day and
 * month are swapped back whenever the day can be a month.
 */
function whatsappDate(v: unknown): string {
  if (typeof v === "number" || /^\d{5}(\.\d+)?$/.test(s(v))) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(v)) * 864e5);
    const dd = d.getUTCDate(), mm = d.getUTCMonth() + 1;
    return dd <= 12 ? ymd(d.getUTCFullYear(), dd, mm) : ymd(d.getUTCFullYear(), mm, dd);
  }
  return textDate(v);
}

/** The district for a place as written: tries the whole text, then "Dist. X", then each word group. */
function placeToDistrict(place: string, L: Lookups): { district: string; address: string } {
  if (!place) return { district: "", address: "" };
  const tries = [place];
  const dist = place.match(/dist(?:rict)?\.?\s*([a-z .]+)/i);
  if (dist) tries.push(dist[1]);
  const parts = place.split(/[,.()/|-]+|\s{2,}/).map((p) => p.trim()).filter(Boolean);
  tries.push(...parts, ...parts.flatMap((p) => p.split(/\s+/)).filter((w) => w.length >= 3)); // "Vasai West" → "Vasai"
  for (const t of tries) {
    const d = L.district(t);
    if (d) return { district: d, address: key(d) === key(place) ? "" : place };
  }
  return { district: place, address: "" }; // not recognised: kept as written; the import lists it for review
}


function firstWord(name: string) {
  const w = name.replace(/^(dr|mr|mrs|ms|shri|smt|sri)\.?\s+/i, "").split(/\s+/)[0] ?? "";
  return w.replace(/[^\p{L}\p{M}]/gu, "") ? w.replace(/[.,]+$/, "") : "";
}

function count(m: Map<string, number>, reason: string) {
  m.set(reason, (m.get(reason) ?? 0) + 1);
}
const skippedList = (m: Map<string, number>) => [...m].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count);

const blankRow = (file: string, today: string): MasterRow => ({
  leadDate: today, leadSource: "", priority: "", waStatus: "", consumerName: "", electricityConsumerNo: "", firstName: "",
  mobile: "", district: "", address: "", units: "", billAmount: "", key: "", file, note: "",
});

// ---------- VocalLabs ----------
function vocallabs(grid: unknown[][], h: number, file: string, L: Lookups): Converted {
  const c = columns(grid[h]);
  const g = (r: unknown[], k: string) => clean(r[c.get(k) ?? -1]);
  const skip = new Map<string, number>();
  const rows: MasterRow[] = [];
  let problems = 0;
  const body = grid.slice(h + 1).filter((r) => r.some((x) => s(x)));
  for (const r of body) {
    const raw = g(r, "phonefrom");
    const m = readMobile(raw);
    if (m.company) { count(skip, "Company's own number"); continue; }
    // Only a clear "not interested" is left out. No interest recorded (short calls, no summary) is kept to be checked,
    // so no positive caller is missed. A caller with several calls is a lead when any one call qualifies.
    const interest = g(r, "userinterest");
    if (/^(false|no|0)$/i.test(interest)) { count(skip, "Not interested"); continue; }
    const interested = yes(interest);
    if (!m.mobile) problems++;
    const name = g(r, "prospectname") || g(r, "contactname");
    const place = placeToDistrict(g(r, "prospectcity"), L);
    const bill = g(r, "monthlybill");
    rows.push({
      ...blankRow(file, L.today),
      leadDate: textDate(g(r, "calldate")) || L.today,
      leadSource: "Inbound",
      priority: interested ? "WARM" : "",
      consumerName: name,
      firstName: firstWord(name),
      mobile: m.mobile ?? raw,
      key: m.mobile ?? "",
      district: place.district,
      address: place.address,
      billAmount: bill,
      note: interested ? "Inbound call · interested" : "Inbound call · interest not recorded: check",
    });
  }
  return { kind: "vocallabs", rows, total: body.length, skipped: skippedList(skip), problems };
}

// ---------- Raya ----------
/** Raya files are per district, named like "Chtt. Sambhaji Nagar 2-12-2026.csv". */
function districtFromFileName(file: string, L: Lookups): string {
  const base = file.replace(/\.[^.]+$/, "").replace(/\d{1,2}[-./]\d{1,2}[-./]\d{2,4}/g, " ").trim();
  const fixed = base.replace(/^ch+t*\.?\s*/i, "Chhatrapati "); // "Chtt." / "Chh." = Chhatrapati
  return L.district(fixed) ?? L.district(base) ?? "";
}

function raya(grid: unknown[][], h: number, file: string, L: Lookups): Converted {
  const c = columns(grid[h]);
  const g = (r: unknown[], k: string) => clean(r[c.get(k) ?? -1]);
  const district = districtFromFileName(file, L);
  const skip = new Map<string, number>();
  const rows: MasterRow[] = [];
  let problems = 0;
  const body = grid.slice(h + 1).filter((r) => r.some((x) => s(x)));
  for (const r of body) {
    // Anything that may be positive is kept; only calls with no sign of a conversation are left out.
    const sentiment = g(r, "sentiment").toLowerCase();
    const positive = sentiment === "positive";
    const completed = yes(g(r, "conversationcompleted"));
    const wa = yes(g(r, "sendwa"));
    const callback = textDate(g(r, "callbackrequested"));
    if (!positive && !completed && !wa && !callback) {
      count(skip, g(r, "contactstatus") === "Unanswered" ? "Not answered" : "Call ended before a conversation");
      continue;
    }
    if (g(r, "solaruser") && yes(g(r, "solaruser"))) { count(skip, "Already has solar"); continue; }
    const raw = g(r, "contactphone");
    const m = readMobile(raw);
    if (m.company) { count(skip, "Company's own number"); continue; }
    if (!m.mobile) problems++;
    const b = m.mobile ? L.batchInfo.get(m.mobile) : undefined;
    const name = g(r, "contactname") || b?.name || "";
    rows.push({
      ...blankRow(file, L.today),
      leadDate: textDate(g(r, "callstarttimeist")) || L.today,
      leadSource: "Raya",
      priority: positive || callback ? "WARM" : "",
      waStatus: wa ? "Yes" : "No",
      consumerName: name,
      firstName: firstWord(name),
      mobile: m.mobile ?? raw,
      key: m.mobile ?? "",
      district,
      units: b?.units ?? "",
      billAmount: b?.bill ?? "",
      note: [sentiment || "no sentiment", completed && "conversation completed", wa && "WhatsApp sent", callback && `callback ${callback.split("-").reverse().join("-")}`]
        .filter(Boolean)
        .join(" · "),
    });
  }
  return { kind: "raya", rows, total: body.length, skipped: skippedList(skip), problems };
}

// ---------- WhatsApp ----------
const FORM_RE = /filled (?:out|in) (?:your|the) form/i;
/** "City: Ballarpur Dist. chandrapur15:40" → "Ballarpur Dist. chandrapur" (the message time is glued on). */
const field = (chat: string, label: string) =>
  (chat.match(new RegExp(`^\\s*${label}\\s*:\\s*(.+)$`, "im"))?.[1] ?? "").replace(/\s*\d{1,2}:\d{2}\s*$/, "").trim();

function whatsapp(grid: unknown[][], h: number, file: string, L: Lookups): Converted {
  const c = columns(grid[h]);
  const raw = (r: unknown[], k: string) => r[c.get(k) ?? -1];
  const skip = new Map<string, number>();
  const rows: MasterRow[] = [];
  let problems = 0;
  const body = grid.slice(h + 1).filter((r) => r.some((x) => s(x)));
  for (const r of body) {
    const chat = s(raw(r, "chatsmessages")).replace(/\r/g, "");
    const chatNo = readMobile(raw(r, "consumermobilenumber"));
    const formNo = readMobile(field(chat, "Phone number")).mobile;
    if (chatNo.company) { count(skip, "Company's own number"); continue; }
    const main = chatNo.mobile ?? formNo;
    if (!main) problems++;
    const numbers = [...new Set([main, formNo].filter(Boolean))];
    const form = FORM_RE.test(chat);
    const display = (s(raw(r, "consumername")).split("\n").find((l) => l.trim().startsWith("~")) ?? "").replace(/^\s*~/, "").trim();
    const name = field(chat, "Full name").replace(/\.$/, "") || display;
    const place = placeToDistrict(field(chat, "City"), L);
    rows.push({
      ...blankRow(file, L.today),
      leadDate: whatsappDate(raw(r, "date")) || L.today,
      leadSource: form ? "MetaAdvt" : "Whatsapp",
      consumerName: name,
      firstName: firstWord(name),
      mobile: numbers.length ? numbers.join(" / ") : s(raw(r, "consumermobilenumber")),
      key: main ?? "",
      district: place.district,
      address: place.address,
      note: form ? "Meta form fill" : "WhatsApp chat",
    });
  }
  return { kind: "whatsapp", rows, total: body.length, skipped: skippedList(skip), problems };
}

// ---------- any other lead file: Website, FE, Meta form download, master sheet / daily lead file ----------
// Header names (lower case, letters and digits only) that mean the same field.
const PHONE = ["mobile", "mobileno", "mobilenumber", "phone", "phoneno", "phonenumber", "contactnumber", "contactno", "whatsappnumber", "customermobile", "mobilenumbers", "contact"];
const SYN = {
  leadDate: ["leaddate", "dateoflead", "date", "createdtime", "createdat", "created", "submittedon", "submissiondate", "timestamp", "enquirydate"],
  leadSource: ["leadsource", "source", "platform"],
  priority: ["priority"],
  waStatus: ["wastatus"],
  consumerName: ["consumername", "fullname", "name", "customername", "contactname", "leadname", "clientname", "yourname"],
  electricityConsumerNo: ["electricityconsumerno", "consumerno", "consumernumber"],
  firstName: ["firstname"],
  mobile: PHONE,
  district: ["district", "city", "location", "place", "town", "area"],
  address: ["address", "fulladdress"],
  units: ["units", "monthlyunits"],
  billAmount: ["billamt", "billamount", "monthlybill", "electricitybill", "averagebill", "bill", "monthlyelectricitybill"],
} as const;

/** Source from the file name: "Website leads 5 Dec.xlsx" → "Website". */
function sourceFromFileName(file: string): string {
  // Words of the name: "FE_leads-05.12.xlsx" → ["fe", "leads", "05", "12"]
  const f = " " + file.toLowerCase().replace(/\.[^.]+$/, "").replace(/[^a-z0-9]+/g, " ") + " ";
  const has = (...ws: string[]) => ws.some((w) => f.includes(" " + w + " ") || (w.length > 4 && f.includes(w)));
  if (has("website", "web")) return "Website";
  if (has("fe", "field")) return "FE";
  if (has("meta", "facebook", "fb", "insta", "instagram")) return "MetaAdvt";
  if (has("whatsapp", "wa")) return "Whatsapp";
  if (has("interakt")) return "Interakt";
  if (has("inbound", "missed")) return "Inbound";
  if (has("cp", "channel")) return "CP";
  if (has("employee", "referral")) return "Employee";
  if (has("raya")) return "Raya";
  if (has("vocallabs", "vocal", "vl")) return "Inbound";
  return "";
}

function generic(grid: unknown[][], h: number, file: string, L: Lookups): Converted {
  const c = columns(grid[h]);
  const col = Object.fromEntries(
    Object.entries(SYN).map(([f, ks]) => [f, (ks as readonly string[]).map((k) => c.get(k)).find((i) => i != null) ?? -1]),
  ) as Record<keyof typeof SYN, number>;
  const fileSource = sourceFromFileName(file) || L.source;
  const rows: MasterRow[] = [];
  let problems = 0;
  const body = grid.slice(h + 1).filter((r) => r.some((x) => s(x)));
  for (const r of body) {
    const v = (k: keyof typeof SYN) => clean(r[col[k]]);
    const m = readMobile(r[col.mobile]);
    if (!m.mobile) problems++;
    const place = placeToDistrict(v("district"), L);
    const d = r[col.leadDate];
    const name = v("consumerName");
    rows.push({
      ...blankRow(file, L.today),
      leadDate: (typeof d === "number" ? whatsappDate(d) : textDate(d)) || L.today,
      leadSource: readLeadSource(v("leadSource")) || fileSource,
      priority: v("priority"),
      waStatus: v("waStatus"),
      consumerName: name,
      electricityConsumerNo: v("electricityConsumerNo"),
      firstName: v("firstName") || firstWord(name),
      mobile: m.mobile ? [m.mobile, ...m.others].join(" / ") : v("mobile"),
      key: m.mobile ?? "",
      district: place.district,
      address: v("address") || place.address,
      units: v("units"),
      billAmount: v("billAmount"),
      note: "Lead file",
    });
  }
  return { kind: "generic", rows, total: body.length, skipped: [], problems };
}

export function convert(grid: unknown[][], file: string, L: Lookups): Converted | null {
  const d = detect(grid);
  if (!d) return null;
  const fn = { vocallabs, raya, whatsapp, generic }[d.kind];
  return fn(grid, d.headerIdx, file, L);
}
