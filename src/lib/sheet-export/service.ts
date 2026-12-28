// "Download as Google Sheet": the two Google Sheets the leads came from, rebuilt from the CRM as .xlsx files in
// the sheets' own layout, with every lead (old and new) as the CRM now has it.
//
//   tracker  "Rite Solar — RC Lead Tracker" (the live sheet): tabs RS Maha Leads, RS MP Leads, RS Bihar Leads.
//            Maharashtra leads on the live tab sit on their own sheet row (so the file can be uploaded back on
//            Import leads → "Calling updates from the sheet"); leads added in the app follow below the last row.
//   archive  The archive copy (Lost Leads, Before Sept 2026, TB Deleted …): the Maharashtra leads that are not on
//            the live tab (sheet_row ≥ 1,000,000). The CRM does not keep which archive tab a lead was on, so they
//            are on one tab.
//
// Each file also has a State-wise and a District-wise count tab, and an Unmapped tab (leads without a district).
// Whole sheets: the state picked in the top bar does not narrow them.
import { PassThrough } from "node:stream";
import ExcelJS from "exceljs";
import { and, asc, eq, gte, like, lte, ne, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { sourceText } from "@/lib/lead-source";
import { appointments, calls, db, districts, leadEvents, leads, states, users } from "@/db";
import { istDate, istDayEnd, istDayStart } from "@/lib/day";
import { stageFor } from "@/lib/gsheet/calls";

export const SHEETS = {
  tracker: { title: "Rite Solar — RC Lead Tracker", file: "RC_Lead_Tracker", button: "RC Lead Tracker" },
  archive: { title: "Rite Solar — RC Lead Tracker (Archive)", file: "RC_Lead_Tracker_Archive", button: "Archive sheet" },
} as const;
export type SheetKey = keyof typeof SHEETS;
export const isSheetKey = (v: string | null): v is SheetKey => v === "tracker" || v === "archive";

const ARCHIVE_ROW = 1_000_000;
const DOWNSTREAM = ["Vendor Briefed", "Survey Done", "Proposal Sent", "Sale Closed", "Installed"];
const OPEN = ["New", "In progress", "Callback scheduled"];

// ---------- the sheets' columns ----------
/** RS Maha Leads (and the archive tabs): A:AK, header on row 3. */
const MAHA_HEAD = [
  "Lead ID", "Date of Lead", "Lead Source", "Priority", "WA Status", "Consumer Name", "Electricity Consumer No ", "First Name", "MOBILE",
  "District", "Address", "Units", "Bill Amt (₹)", "Date of Calling", "Telecaller Name", "Pipeline Stage", "Residential / C&I / RWA",
  "Survay Date", "Reschedule Date", "Visit Time", "Followup Date", "Telecaller Remarks", "Field Expert Assigned", "Survey Done Date",
  "System Size (kW)", "Financing Type", "Subsidy Status", "Field Expert Remarks", "Proposal Sent Date", "Portal Registry Date",
  "Vendor Selection Date", "Upload Agreement Date", "Installaiton Date", "Project Commissioning Date", "Subsidy Request Date",
  "Subsidy Deposit Date", "Remarks",
];
/** The group labels on row 2: campaign import A–N, telecaller O–V, field team W onwards. */
const MAHA_GROUPS: [number, string][] = [[1, "Auto Filled From Campaign Import"], [15, "Telecaller Inputs"], [23, "Field Expert / Project Co-ordinator Inputs"]];
const MAHA_WIDTHS = [10, 12, 14, 9, 12, 26, 16, 14, 13, 16, 26, 8, 11, 12, 14, 22, 14, 13, 13, 10, 12, 34, 18, 13];

/** RS MP Leads / RS Bihar Leads: A:Z, header on row 3. */
const SHORT_HEAD = [
  "S.No", "Date of Lead", "Lead Source", "Priority", "WA Status", "Consumer Name", "First Name", "Mobile", "District", "Call Summary",
  "Units", "Bill Amt (₹)", "Telecaller Name", "Pipeline Stage", "Survey Appointment Date", "Followup Date", "Telecaller Remarks",
  "Field Expert Assigned", "Survey Done Date", "System Size (kW)", "Financing Type", "Subsidy Status", "Field Expert Remarks",
  "Proposal Sent Date", "Portal Registry Date", "Remarks",
];
const SHORT_GROUPS: [number, string][] = [[1, "Auto Filled From Campaign Import"], [13, "Telecaller Inputs"], [18, "Field Expert / Project Co-ordinator Inputs"]];
const SHORT_WIDTHS = [6, 12, 14, 9, 12, 26, 14, 13, 16, 20, 8, 11, 14, 22, 14, 12, 34, 18];

// ---------- a lead as the sheet shows it ----------
type Lead = {
  id: number; sheetRow: number | null; code: string | null; state: string; leadDate: string | null; source: string | null;
  priority: string | null; wa: string | null; name: string | null; cno: string | null; first: string | null; mobile: string | null;
  mobileRaw: string | null; others: string | null; district: string | null; districtRaw: string | null; address: string | null;
  units: string | null; bill: string | null; status: string; sheetStage: string | null; segment: string | null; owner: string | null;
  sheetCalledOn: string | null; sheetCaller: string | null; lastCalledAt: Date | null; nextCallAt: Date | null; createdAt: Date;
};
type Extra = { remark?: string; sheetRemark?: string; fe?: string; fu?: string; appt?: { date: string; slot: string; status: string } };

const dmy = (d: string | null | undefined) => (d ? d.split("-").reverse().join("-") : "");
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dMonY = (d: string) => `${d.slice(8, 10)}-${MON[Number(d.slice(5, 7)) - 1]}-${d.slice(0, 4)}`;
const num = (v: string | null) => (v == null || v === "" || Number.isNaN(Number(v)) ? "" : Number(v));

/** The Pipeline Stage: the sheet's own, unless the CRM has since moved the lead on (same mapping as the sheet sync). */
function stageOf(l: Lead): string {
  const cur = l.sheetStage ?? "";
  if (DOWNSTREAM.includes(cur)) return cur;
  // Not called yet: the sheet's own stage (blank or "Assigned") stays as it is.
  if (l.status === "New") return cur;
  const want = stageFor(l.status, cur);
  return want || cur;
}

/** The day of the latest call: the sheet's or the app's, whichever is later. */
function calledOn(l: Lead): string {
  const app = l.lastCalledAt ? istDate(l.lastCalledAt) : "";
  const sh = l.sheetCalledOn ?? "";
  return app > sh ? app : sh;
}

function cellsOf(l: Lead, x: Extra) {
  const appt = x.appt;
  const followup = OPEN.includes(l.status) && l.nextCallAt ? dmy(istDate(l.nextCallAt)) : (x.fu ?? "");
  const mobile = l.mobile ? [l.mobile, ...(l.others ? [l.others] : [])].join(" / ") : (l.mobileRaw ?? "");
  return {
    code: l.code ?? "", leadDate: dmy(l.leadDate), source: l.source ?? "", priority: l.priority ?? "", wa: l.wa ?? "",
    name: l.name ?? "", cno: l.cno ?? "", first: l.first ?? "", mobile, district: l.district ?? l.districtRaw ?? "",
    address: l.address ?? "", units: num(l.units), bill: num(l.bill), called: dmy(calledOn(l)),
    // The sheet's telecaller while its call is the latest one (as the sheet named her), else the lead's telecaller.
    tc: (l.sheetCalledOn && l.sheetCalledOn === calledOn(l) ? l.sheetCaller : null) ?? l.owner ?? "", stage: stageOf(l),
    segment: l.segment ?? "",
    survey: appt && appt.status !== "rescheduled" ? dMonY(appt.date) : "",
    resched: appt && appt.status === "rescheduled" ? dMonY(appt.date) : "",
    time: appt?.slot ?? "", followup, remarks: x.remark ?? x.sheetRemark ?? "", fe: x.fe ?? "",
  };
}

function mahaRow(l: Lead, x: Extra): (string | number)[] {
  const c = cellsOf(l, x);
  return [c.code, c.leadDate, c.source, c.priority, c.wa, c.name, c.cno, c.first, c.mobile, c.district, c.address, c.units, c.bill,
    c.called, c.tc, c.stage, c.segment, c.survey, c.resched, c.time, c.followup, c.remarks, c.fe];
}
function shortRow(l: Lead, x: Extra, sno: number): (string | number)[] {
  const c = cellsOf(l, x);
  return [sno, c.leadDate, c.source, c.priority, c.wa, c.name, c.first, c.mobile, c.district, "", c.units, c.bill, c.tc, c.stage,
    c.survey || c.resched, c.followup, c.remarks, c.fe];
}

// ---------- reading the CRM ----------
/** Lead ids as one Postgres int[] parameter (a list of single parameters breaks past ~65k ids). */
const intArray = (ids: number[]) => sql`${`{${ids.join(",")}}`}::int[]`;

async function readLeads(where?: SQL) {
  const caller = alias(users, "caller");
  const list: Lead[] = await db
    .select({
      id: leads.id, sheetRow: leads.sheetRow, code: leads.sheetLeadId, state: states.code, leadDate: leads.leadDate, source: sourceText,
      priority: leads.priority, wa: leads.waStatus, name: leads.consumerName, cno: leads.electricityConsumerNo, first: leads.firstName,
      mobile: leads.mobile, mobileRaw: leads.mobileRaw, others: leads.otherMobiles, district: districts.name, districtRaw: leads.districtRaw,
      address: leads.address, units: leads.units, bill: leads.billAmount, status: leads.status, sheetStage: leads.sheetStage,
      segment: leads.segment, owner: users.name, sheetCalledOn: leads.sheetCalledOn, sheetCaller: caller.name, lastCalledAt: leads.lastCalledAt, nextCallAt: leads.nextCallAt,
      createdAt: leads.createdAt,
    })
    .from(leads)
    .innerJoin(states, eq(states.id, leads.stateId))
    .leftJoin(districts, eq(districts.id, leads.districtId))
    .leftJoin(users, eq(users.id, leads.ownerId))
    .leftJoin(caller, eq(caller.id, leads.sheetCallerId))
    .where(where)
    .orderBy(sql`${leads.sheetRow} asc nulls last`, asc(leads.id));

  const extra = new Map<number, Extra>();
  const get = (id: number) => extra.get(id) ?? (extra.set(id, {}), extra.get(id)!);
  // A narrowed read (the Leads page breakdown) only looks up the extras of its own leads.
  if (where && list.length === 0) return { list, extra };
  const ids = where ? list.map((l) => l.id) : null;
  const only = (col: typeof calls.leadId | typeof leadEvents.leadId | typeof appointments.leadId) => (ids ? sql` and ${col} = any(${intArray(ids)})` : sql``);

  // Latest remark written in the app.
  const appRem = await db.execute<{ lead_id: number; remarks: string }>(sql`
    select distinct on (${calls.leadId}) ${calls.leadId} as lead_id, ${calls.remarks} as remarks from ${calls}
    where nullif(trim(${calls.remarks}), '') is not null${only(calls.leadId)} order by ${calls.leadId}, ${calls.calledAt} desc`);
  for (const r of appRem.rows) get(r.lead_id).remark = r.remarks;

  // The latest row the sheet showed for the lead: remarks, field expert and follow-up as written there.
  const notes = await db
    .selectDistinctOn([leadEvents.leadId], { leadId: leadEvents.leadId, v: leadEvents.newValue })
    .from(leadEvents)
    .where(and(like(leadEvents.newValue, "From the Google Sheet:%"), ids ? sql`${leadEvents.leadId} = any(${intArray(ids)})` : undefined))
    .orderBy(leadEvents.leadId, sql`${leadEvents.at} desc`);
  for (const n of notes) {
    const v = n.v ?? "";
    const e = get(n.leadId);
    e.sheetRemark = v.match(/remarks: "(.*?)"(?: · (?:field expert |lead date "|units "|bill "|follow-up ")|$)/)?.[1];
    e.fe = v.match(/ · field expert (.*?)(?: · follow-up "|$)/)?.[1];
    e.fu = v.match(/follow-up "(.*?)"/)?.[1];
  }

  // Latest live appointment.
  const appts = await db
    .selectDistinctOn([appointments.leadId], { leadId: appointments.leadId, date: appointments.apptDate, slot: appointments.timeSlot, status: appointments.status })
    .from(appointments)
    .where(and(ne(appointments.status, "cancelled"), ids ? sql`${appointments.leadId} = any(${intArray(ids)})` : undefined))
    .orderBy(appointments.leadId, sql`${appointments.id} desc`);
  for (const a of appts) get(a.leadId).appt = { date: a.date, slot: /1899/.test(a.slot) ? "" : a.slot, status: a.status };

  return { list, extra };
}

// ---------- writing the workbook ----------
const NAVY = "FF0B2545";
const GOLD = "FFFFF4CC";

function sheetHead(ws: ExcelJS.Worksheet, head: string[], groups: [number, string][], widths: number[]) {
  ws.columns = head.map((_, i) => ({ width: widths[i] ?? 14 }));
  const r1 = ws.getRow(1);
  r1.getCell(1).value = "🌞  RITE SOLAR — RC LEAD TRACKER  |  Update Pipeline Stage, Follow-up Date & Remarks";
  r1.getCell(1).font = { bold: true, size: 13, color: { argb: NAVY } };
  r1.height = 24;
  r1.commit();
  const r2 = ws.getRow(2);
  for (const [col, label] of groups) {
    r2.getCell(col).value = label;
    r2.getCell(col).font = { bold: true, italic: true, color: { argb: "FF5B6573" } };
  }
  r2.commit();
  const r3 = ws.getRow(3);
  head.forEach((h, i) => {
    const c = r3.getCell(i + 1);
    c.value = h;
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } };
    c.alignment = { vertical: "middle", wrapText: true };
  });
  r3.height = 30;
  r3.commit();
}

function addLeadsTab(
  wb: ExcelJS.stream.xlsx.WorkbookWriter,
  name: string,
  rows: Lead[],
  extra: Map<number, Extra>,
  layout: "maha" | "short",
  keepRows = false,
) {
  const maha = layout === "maha";
  const head = maha ? MAHA_HEAD : SHORT_HEAD;
  // Mobile (I / H) as text, so 10-digit numbers never turn into 9.19E+09.
  const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 3 }] });
  sheetHead(ws, head, maha ? MAHA_GROUPS : SHORT_GROUPS, maha ? MAHA_WIDTHS : SHORT_WIDTHS);
  let at = 4;
  let sno = 0;
  for (const l of rows) {
    // Live-tab leads keep their sheet row; the rows between stay blank, as in the sheet.
    if (keepRows && l.sheetRow != null && l.sheetRow < ARCHIVE_ROW) while (at < l.sheetRow) ws.getRow(at++).commit();
    const row = ws.getRow(at++);
    row.values = maha ? mahaRow(l, extra.get(l.id) ?? {}) : shortRow(l, extra.get(l.id) ?? {}, ++sno);
    row.getCell(maha ? 9 : 8).numFmt = "@";
    row.commit();
  }
  ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3, column: head.length } };
  ws.commit();
}

type Bucket = "blank" | "assigned" | "later" | "appt" | "field" | "lost" | "installed" | "dup";
const BUCKETS: [Bucket, string][] = [
  ["blank", "Not called yet"], ["assigned", "Assigned"], ["later", "Interested - Call Later"], ["appt", "Appointment Fixed"],
  ["field", "Survey / Proposal / Sale"], ["lost", "Lost / Not Interested"], ["installed", "Already Installed"], ["dup", "Duplicates"],
];
function bucketOf(stage: string): Bucket {
  if (!stage) return "blank";
  if (stage === "Assigned") return "assigned";
  if (stage === "Interested - Call Later") return "later";
  if (stage === "Appointment Fixed") return "appt";
  if (DOWNSTREAM.includes(stage)) return "field";
  if (stage === "Already Installed") return "installed";
  if (stage === "Duplicates") return "dup";
  return "lost";
}

function addCountTab(wb: ExcelJS.stream.xlsx.WorkbookWriter, name: string, keyHead: string[], groups: Map<string, { keys: string[]; leads: Lead[] }>) {
  const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
  const head = [...keyHead, "Total leads", ...BUCKETS.map((b) => b[1])];
  ws.columns = head.map((_, i) => ({ width: i < keyHead.length ? 26 : 14 }));
  const h = ws.getRow(1);
  head.forEach((t, i) => {
    const c = h.getCell(i + 1);
    c.value = t;
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } };
    c.alignment = { vertical: "middle", wrapText: true };
  });
  h.height = 30;
  h.commit();
  const total = new Map<Bucket, number>();
  let all = 0;
  for (const g of groups.values()) {
    const c = new Map<Bucket, number>();
    for (const l of g.leads) {
      const b = bucketOf(stageOf(l));
      c.set(b, (c.get(b) ?? 0) + 1);
      total.set(b, (total.get(b) ?? 0) + 1);
    }
    all += g.leads.length;
    const row = ws.addRow([...g.keys, g.leads.length, ...BUCKETS.map(([b]) => c.get(b) ?? 0)]);
    if (g.keys.includes("Unmapped")) row.eachCell((cell) => (cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: GOLD } }));
    row.commit();
  }
  const t = ws.addRow([...keyHead.map((_, i) => (i === 0 ? "Total" : "")), all, ...BUCKETS.map(([b]) => total.get(b) ?? 0)]);
  t.font = { bold: true };
  t.commit();
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: head.length } };
  ws.commit();
}

const STATE_NAME: Record<string, string> = { MH: "Maharashtra", MP: "Madhya Pradesh", BR: "Bihar", JH: "Jharkhand" };

/** The .xlsx of one of the two sheets, and how many leads it holds. */
export async function sheetXlsx(key: SheetKey): Promise<{ buf: Buffer; file: string; count: number }> {
  const { list, extra } = await readLeads();
  const archived = (l: Lead) => l.state === "MH" && l.sheetRow != null && l.sheetRow >= ARCHIVE_ROW;
  const mine = list.filter((l) => (key === "archive" ? archived(l) : !archived(l)));

  const chunks: Buffer[] = [];
  const out = new PassThrough();
  out.on("data", (c: Buffer) => chunks.push(c));
  const wb = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: out, useStyles: true, useSharedStrings: false });
  wb.creator = "Rite Solar Lead CRM";
  wb.created = new Date();

  if (key === "tracker") {
    // Live-tab rows in sheet order, then the leads added since (oldest first), as the sheet appends them.
    addLeadsTab(wb, "RS Maha Leads", mine.filter((l) => l.state === "MH"), extra, "maha", true);
    addLeadsTab(wb, "RS MP Leads", mine.filter((l) => l.state === "MP"), extra, "short");
    addLeadsTab(wb, "RS Bihar Leads", mine.filter((l) => l.state === "BR"), extra, "short");
    // Any other state added later gets its own tab in the Maharashtra layout.
    for (const s of [...new Set(mine.map((l) => l.state))].filter((s) => !["MH", "MP", "BR"].includes(s)))
      addLeadsTab(wb, `RS ${s} Leads`, mine.filter((l) => l.state === s), extra, "maha");
  } else {
    addLeadsTab(wb, "MAHA Leads (Archive)", mine, extra, "maha");
  }

  // Counts by state and by district (stage groups), then the leads without a district.
  const byState = new Map<string, { keys: string[]; leads: Lead[] }>();
  const byDistrict = new Map<string, { keys: string[]; leads: Lead[] }>();
  for (const l of mine) {
    const st = STATE_NAME[l.state] ?? l.state;
    (byState.get(st) ?? byState.set(st, { keys: [st], leads: [] }).get(st)!).leads.push(l);
    const d = l.district ?? "Unmapped";
    const k = `${st}|${d}`;
    (byDistrict.get(k) ?? byDistrict.set(k, { keys: [st, d], leads: [] }).get(k)!).leads.push(l);
  }
  const sortedDistricts = new Map(
    [...byDistrict].sort(([, a], [, b]) => a.keys[0].localeCompare(b.keys[0]) || (a.keys[1] === "Unmapped" ? 1 : b.keys[1] === "Unmapped" ? -1 : a.keys[1].localeCompare(b.keys[1]))),
  );
  addCountTab(wb, "State-wise", ["State"], byState);
  addCountTab(wb, "District-wise", ["State", "District"], sortedDistricts);
  const unmapped = mine.filter((l) => !l.district);
  // Unmapped: the district as written ("Nagpur District", "-", blank) stays in column J, to be fixed on the lead page.
  addLeadsTab(wb, "Unmapped", unmapped, extra, "maha");

  await wb.commit();
  return { buf: Buffer.concat(chunks), file: `${SHEETS[key].file}_${istDate()}.xlsx`, count: mine.length };
}

// ---------- Leads page → Full breakdown ----------
/** The RS Maha Leads columns the CRM fills (A–W); the field team's columns after them are always blank here. */
export const TRACKER_HEAD = MAHA_HEAD.slice(0, 23);

/** What happened to a lead in the window: added to the CRM, called, appointment booked. */
export type Activity = "new" | "called" | "booked";

/** One call: when (IST "HH:MM", "" from the sheet), its result, and which of the lead's calls that day it is. */
export type DayCall = { time: string; outcome: string; reason: string; nth: number; of: number };
/** One call, or a lead added / booked on a day without a call. tc = who called (no call: the lead's telecaller). */
export type DayRow = { id: number; day: string; tags: Activity[]; state: string; tc: string; call: DayCall | null; cells: (string | number)[] };

/**
 * Everything that happened between `from` and `to` (YYYY-MM-DD, IST), in the RS Maha Leads layout, latest first:
 * leads added to the CRM, calls (in the app, or the sheet's "Date of Calling"), appointments booked.
 * One row per CALL, as the Dashboard counts them: a lead called twice in a day has two rows, and a new call never
 * takes it off an earlier day. A day without a call has one row. A call's row keeps its own date, telecaller and
 * remark; the other columns are the lead as it is now. "New" and "booked" are on one row a day, so they count once.
 */
export async function recentTrackerRows(from: string, to: string, state?: SQL): Promise<DayRow[]> {
  const start = istDayStart(from), end = istDayEnd(to);
  const inApp = sql`exists (select 1 from calls c where c.lead_id = "leads"."id" and c.called_at >= ${start} and c.called_at < ${end})`;
  const onSheet = and(gte(leads.sheetCalledOn, from), lte(leads.sheetCalledOn, to));
  const added = and(gte(leads.createdAt, start), sql`${leads.createdAt} < ${end}`);
  type Call = { lead_id: number; day: string; time: string; tc: string | null; outcome: string; reason: string | null; remarks: string | null };
  const [{ list, extra }, dayCalls, bookings] = await Promise.all([
    readLeads(and(state, or(inApp, onSheet, added))),
    db.execute<Call>(sql`
      select c.lead_id, (c.called_at at time zone 'Asia/Kolkata')::date::text as day, to_char(c.called_at at time zone 'Asia/Kolkata', 'HH24:MI') as time,
        u.name as tc, c.outcome::text as outcome, c.reason, c.remarks
      from calls c left join users u on u.id = c.user_id
      where c.called_at >= ${start} and c.called_at < ${end} order by c.lead_id, c.called_at, c.id`),
    db.execute<{ lead_id: number; day: string }>(sql`
      select distinct lead_id, (created_at at time zone 'Asia/Kolkata')::date::text as day from appointments
      where created_at >= ${start} and created_at < ${end}`),
  ]);
  const callsOf = new Map<number, Map<string, Call[]>>();
  for (const c of dayCalls.rows) {
    const byDay = callsOf.get(c.lead_id) ?? callsOf.set(c.lead_id, new Map()).get(c.lead_id)!;
    (byDay.get(c.day) ?? byDay.set(c.day, []).get(c.day)!).push(c);
  }
  const bookedOf = new Map<number, Set<string>>();
  for (const b of bookings.rows) (bookedOf.get(b.lead_id) ?? bookedOf.set(b.lead_id, new Set()).get(b.lead_id)!).add(b.day);

  const rows: DayRow[] = [];
  for (const l of list) {
    const base = mahaRow(l, extra.get(l.id) ?? {});
    const app = callsOf.get(l.id);
    const booked = bookedOf.get(l.id);
    const createdDay = istDate(l.createdAt);
    const sheetDay = l.sheetCalledOn && l.sheetCalledOn >= from && l.sheetCalledOn <= to ? l.sheetCalledOn : null;
    const days = new Set([...(app?.keys() ?? []), ...(booked ?? [])]);
    if (sheetDay) days.add(sheetDay);
    if (createdDay >= from && createdDay <= to) days.add(createdDay);
    for (const day of days) {
      const list = app?.get(day) ?? [];
      const add = (call: DayCall | null, tags: Activity[], cells: (string | number)[]) =>
        rows.push({ id: l.id, day, tags, state: l.state, tc: String(cells[14] || "—"), call, cells });
      const isNew: Activity[] = day === createdDay ? ["new"] : [];
      const isBooked: Activity[] = booked?.has(day) ? ["booked"] : [];
      if (!list.length) {
        const cells = [...base];
        const onSheetDay = day === sheetDay;
        if (onSheetDay) {
          cells[13] = dmy(day);
          cells[14] = l.sheetCaller ?? base[14];
        }
        add(onSheetDay ? { time: "", outcome: "", reason: "", nth: 1, of: 1 } : null, [...isNew, ...(onSheetDay ? ["called" as const] : []), ...isBooked], cells);
        continue;
      }
      // Booked goes on the call that booked it, new on the day's last call.
      const last = list.length - 1;
      const bookedAt = list.findLastIndex((c) => c.outcome === "Appointment booked" || c.outcome === "Rescheduled");
      list.forEach((c, i) => {
        const cells = [...base];
        cells[13] = dmy(day);
        cells[14] = c.tc ?? base[14];
        cells[21] = c.remarks?.trim() ?? "";
        add(
          { time: c.time, outcome: c.outcome, reason: c.reason?.trim() ?? "", nth: i + 1, of: list.length },
          [...(i === last ? isNew : []), "called", ...(i === (bookedAt < 0 ? last : bookedAt) ? isBooked : [])],
          cells,
        );
      });
    }
  }
  return rows.sort((a, b) => b.day.localeCompare(a.day) || a.tc.localeCompare(b.tc) || b.id - a.id || (b.call?.nth ?? 0) - (a.call?.nth ?? 0));
}

/** "Called twice (1st call)"; "" for a lead called once that day. */
export function repeatCall(c: DayCall | null): string {
  if (!c || c.of < 2) return "";
  const nth = c.nth === 1 ? "1st" : c.nth === 2 ? "2nd" : c.nth === 3 ? "3rd" : `${c.nth}th`;
  return `Called ${c.of === 2 ? "twice" : `${c.of} times`} (${nth} call)`;
}
