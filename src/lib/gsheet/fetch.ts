// Brings the telecallers' work in the Google Sheet "RS Maha Leads" (the master sheet) into the CRM.
//
// For every sheet row it finds the lead (by its sheet row, checked against the mobile number, else by the
// mobile number) and compares the calling columns with what the CRM last saw:
//   N Date of Calling · O Telecaller · P Pipeline Stage · Q Segment · R/S/T visit date and time · U Followup · V Remarks
// A changed row updates the lead in place: status (from the stage, same mapping as the migration), owner,
// the sheet's call date, next call (from the follow-up date), the appointment, and one history note with the
// row as the sheet now shows it. Rows not in the CRM yet are added as new leads.
//
// The CRM wins when it has a call on or after the sheet's Date of Calling: then status, owner, next call and
// appointment are left alone and the row is listed as "kept the CRM's call". Remarks and follow-up are told
// apart from what the CRM already has by the earlier history notes, so running it again changes nothing.
import { stateIdByCode } from "@/lib/state";
/** The state of the sheet tab this refresh reads ("RS Maha Leads"). */
const SHEET_STATE = "MH";
import "server-only";
import { eq, like, ne, sql } from "drizzle-orm";
import { appointments, calls, db, districts, imports, leadEvents, leads, users } from "@/db";
import { istDate } from "@/lib/day";
import { nextBatch } from "@/lib/import/batch";
import { districtKey, readMobile } from "@/lib/import/normalize";
import { stageFor } from "./calls";
import { amount, atHour, cell, DOWNSTREAM, dmy, EXTRA_DISTRICTS, type SheetRows, sheetDate, sheetNote, sheetOutcome, tcName } from "./rows";

type Status = (typeof leads.$inferSelect)["status"];
const OPEN: Status[] = ["New", "In progress", "Callback scheduled"];

export type Change = { field: string; from: string; to: string };
export type LeadUpdate = {
  leadId: number;
  row: number;
  mobile: string;
  changes: Change[];
  set: Partial<typeof leads.$inferInsert>;
  oldStatus: Status;
  newOwner: number | null;
  note: string | null;
  appt: { create: typeof appointments.$inferInsert } | { update: number; apptDate: string; timeSlot: string } | null;
};
export type NewLead = { row: number; mobile: string | null; values: typeof leads.$inferInsert; note: string; appt: Omit<typeof appointments.$inferInsert, "leadId"> | null; repeatOfMobile: string | null };
export type FetchPlan = {
  rows: number;
  matched: number;
  updates: LeadUpdate[];
  /** The sheet's Lead ID ("RS-0397") for leads whose ID in the CRM differs. */
  ids: { leadId: number; code: string }[];
  fresh: NewLead[];
  keptCrm: { leadId: number; row: number; mobile: string; crmCall: string; sheet: string }[];
  skipped: { row: number; mobile: string; reason: string }[];
};

/** The stage → status mapping of the migration (spec 10). null: the stage says nothing the CRM can use. */
function statusFor(stage: string, called: boolean, apptDay: string, today: string): Status | null {
  if (stage === "Assigned") return called ? "In progress" : "New";
  if (stage === "Interested - Call Later") return "Callback scheduled";
  if (DOWNSTREAM.includes(stage)) return "Exported to SolarOps";
  if (stage === "Appointment Fixed") return apptDay && apptDay < today ? "Exported to SolarOps" : "Appointment booked";
  if (stage === "Lost / Not Interested") return "Not interested";
  if (stage === "Already Installed") return "Already installed";
  if (stage === "Duplicates") return "Duplicate";
  return null;
}

const fmt = (d: Date | null) => (d ? dmy(istDate(d)) : "");

/** Compares the sheet with the CRM. Reads only; `apply` writes the result. */
export async function planFetch(sheet: SheetRows, today = istDate()): Promise<FetchPlan> {
  const people = await db.select({ id: users.id, name: users.name, role: users.role }).from(users);
  const tcIds = new Map(people.filter((u) => u.role === "telecaller").map((u) => [u.name, u.id]));
  const nameOf = new Map(people.map((u) => [u.id, u.name]));
  const admin = people.find((u) => u.role === "admin") ?? people.find((u) => u.role === "manager");
  if (!admin) throw new Error("Create the admin user first (npm run db:seed).");

  const all = await db
    .select({
      id: leads.id, mobile: leads.mobile, sheetRow: leads.sheetRow, status: leads.status, ownerId: leads.ownerId, nextCallAt: leads.nextCallAt,
      sheetStage: leads.sheetStage, sheetCalledOn: leads.sheetCalledOn, sheetCallerId: leads.sheetCallerId, segment: leads.segment, address: leads.address,
      lastCalledAt: leads.lastCalledAt, lastOutcome: leads.lastOutcome, repeatOf: leads.repeatOf, doneOn: leads.doneOn, sheetLeadId: leads.sheetLeadId,
    })
    .from(leads);
  const byRow = new Map(all.filter((l) => l.sheetRow != null).map((l) => [l.sheetRow!, l]));
  const byMobile = new Map<string, typeof all>();
  for (const l of all) if (l.mobile) byMobile.set(l.mobile, [...(byMobile.get(l.mobile) ?? []), l]);

  // What the CRM already knows from the sheet: the notes earlier migrations / refreshes wrote.
  const notes = new Map<number, string>();
  for (const e of await db
    .select({ leadId: leadEvents.leadId, v: leadEvents.newValue })
    .from(leadEvents)
    .where(like(leadEvents.newValue, "From the Google Sheet:%")))
    notes.set(e.leadId, `${notes.get(e.leadId) ?? ""}\n${e.v}`);
  const crmCall = new Map(
    (await db.select({ leadId: calls.leadId, at: sql<string>`max(${calls.calledAt})` }).from(calls).groupBy(calls.leadId)).map((x) => [x.leadId, istDate(new Date(x.at))]),
  );
  const liveAppt = new Map<number, { id: number; apptDate: string; timeSlot: string; status: string }>();
  for (const a of await db
    .select({ id: appointments.id, leadId: appointments.leadId, apptDate: appointments.apptDate, timeSlot: appointments.timeSlot, status: appointments.status })
    .from(appointments)
    .where(ne(appointments.status, "cancelled"))
    .orderBy(appointments.id))
    liveAppt.set(a.leadId, a);

  // "RS Maha Leads" is the Maharashtra tab: its leads and district spellings are Maharashtra's.
  const stateId = await stateIdByCode(SHEET_STATE);
  const dRows = await db.select().from(districts).where(eq(districts.stateId, stateId));
  const dByKey = new Map<string, number>();
  for (const d of dRows) {
    dByKey.set(districtKey(d.name), d.id);
    for (const a of d.aliases) dByKey.set(districtKey(a), d.id);
  }
  const dByName = new Map(dRows.map((d) => [d.name, d.id]));
  for (const [k, name] of Object.entries(EXTRA_DISTRICTS)) if (!dByKey.has(k) && dByName.has(name)) dByKey.set(k, dByName.get(name)!);

  // ---------- match rows to leads ----------
  type Row = { r: string[]; row: number; mobile: string | null };
  const rows: Row[] = [];
  const plan: FetchPlan = { rows: 0, matched: 0, updates: [], ids: [], fresh: [], keptCrm: [], skipped: [] };
  sheet.rows.forEach((r, i) => {
    if (!r.some((x) => (x ?? "").trim())) return;
    plan.rows++;
    const m = readMobile(cell(r, "mob"));
    if (m.company) return; // the company's own number: never a lead
    rows.push({ r, row: i + sheet.firstRow, mobile: m.mobile });
  });
  const used = new Set<number>();
  const match = new Map<Row, (typeof all)[number]>();
  // 1) the lead written from this very row, if it still has the same number
  for (const x of rows) {
    const L = byRow.get(x.row);
    // Same number; or the sheet now shows a number the CRM lacks / a number the sheet can't show (9.20E+11).
    if (L && (L.mobile === x.mobile || !L.mobile || !x.mobile)) { match.set(x, L); used.add(L.id); }
  }
  // 2) else by number (rows inserted or deleted in the sheet move rows; leads added by the CRM have no row yet)
  for (const x of rows) {
    if (match.has(x) || !x.mobile) continue;
    const free = (byMobile.get(x.mobile) ?? []).filter((l) => !used.has(l.id));
    if (!free.length) continue;
    const L = free.sort((a, b) => Math.abs((a.sheetRow ?? 1e9) - x.row) - Math.abs((b.sheetRow ?? 1e9) - x.row))[0];
    match.set(x, L);
    used.add(L.id);
  }

  for (const x of rows) {
    const { r, row } = x;
    const L = match.get(x);
    const called = sheetDate(cell(r, "called"));
    const tcRaw = cell(r, "tc");
    // Leads are assigned in the app only: the sheet's telecaller counts only for a row she has called.
    const owner = called ? (tcIds.get(tcName(tcRaw)) ?? null) : null;
    const stage = cell(r, "stage");
    const apptDay = sheetDate(cell(r, "resched")) || sheetDate(cell(r, "survey"));
    const slot = /1899/.test(cell(r, "vtime")) ? "" : cell(r, "vtime"); // an empty time cell shows as 30-Dec-1899
    const seg = cell(r, "seg");
    const fu = cell(r, "fu"), fuDay = sheetDate(fu);
    const rem = cell(r, "rem");
    const isAppt = stage === "Appointment Fixed" || DOWNSTREAM.includes(stage);
    const code = /^RS-\d+$/i.test(cell(r, "id")) ? cell(r, "id").toUpperCase() : null;

    // ---------- a row the CRM doesn't have yet ----------
    if (!L) {
      if (!x.mobile) { plan.skipped.push({ row, mobile: cell(r, "mob"), reason: "No readable mobile number: not added" }); continue; }
      if (byRow.has(row)) {
        plan.skipped.push({ row, mobile: x.mobile, reason: `Row number is held by lead #${byRow.get(row)!.id} (${byRow.get(row)!.mobile ?? "no number"}): rows moved in the sheet?` });
        continue;
      }
      const rawDist = cell(r, "dist");
      const status: Status = statusFor(stage, !!called, apptDay, today) ?? "New";
      // The same number on an earlier row (in the CRM, or new in this run): its own lead, linked to the first.
      const repeatOf = (byMobile.get(x.mobile) ?? []).find((l) => !l.repeatOf)?.id ?? null;
      const mob = x.mobile;
      plan.fresh.push({
        row,
        mobile: mob,
        repeatOfMobile: !repeatOf && plan.fresh.some((f) => f.mobile === mob) ? mob : null,
        note: sheetNote(r, called),
        values: {
          stateId,
          mobile: x.mobile,
          mobileRaw: readMobile(cell(r, "mob")).raw,
          otherMobiles: readMobile(cell(r, "mob")).others.join(", ") || null,
          consumerName: cell(r, "name") || null, firstName: cell(r, "first") || null, electricityConsumerNo: cell(r, "cno") || null,
          districtId: rawDist && rawDist !== "-" ? (dByKey.get(districtKey(rawDist)) ?? null) : null, districtRaw: rawDist || null,
          address: cell(r, "addr") || null, units: amount(cell(r, "units")), billAmount: amount(cell(r, "bill")),
          leadSource: cell(r, "src") || null, leadDate: sheetDate(cell(r, "ldate")) || null, waStatus: cell(r, "wa") || null,
          priority: cell(r, "pri") || null, segment: seg || null,
          status, ownerId: owner,
          // Given to her in the sheet: dated by the sheet's call or lead date, not by this refresh.
          assignedAt: owner ? atHour(called) : null,
          nextCallAt: OPEN.includes(status) && fuDay ? atHour(fuDay) : null,
          lastCalledAt: called ? atHour(called, 12) : null, lastOutcome: called ? sheetOutcome(stage, rem) : null, sheetRow: row, sheetStage: stage || null,
          sheetCalledOn: called || null, sheetCallerId: called && owner ? owner : null, repeatOf,
          ...(code ? { sheetLeadId: code } : {}), // none in the sheet: the next number (highest + 1)
          ...(called === today && owner ? { doneOn: today, doneBy: owner } : {}),
        },
        appt: isAppt && apptDay
          ? { bookedBy: owner ?? admin.id, apptDate: apptDay, timeSlot: slot, address: cell(r, "addr"), segment: seg, status: status === "Exported to SolarOps" ? "exported" : "booked", exportedAt: status === "Exported to SolarOps" ? new Date() : null }
          : null,
      });
      continue;
    }

    // ---------- a lead the CRM has: what changed in the sheet ----------
    plan.matched++;
    if (code && code !== L.sheetLeadId) plan.ids.push({ leadId: L.id, code });
    const seen = notes.get(L.id) ?? "";
    const ch: Change[] = [];
    const set: LeadUpdate["set"] = {};
    // A Date of Calling that is the day of the CRM's own latest call is that call written back (e.g. from the
    // "RC Lead Tracker" download), not a second call made in the sheet.
    const calledChanged = !!called && called !== (L.sheetCalledOn ?? "") && called !== crmCall.get(L.id);
    const stageChanged = stage !== (L.sheetStage ?? "");
    // Same call date, but the sheet now names another telecaller for it (a corrected name): credit the call to her.
    const callerChanged = !calledChanged && !!called && !!owner && owner !== L.sheetCallerId;
    // A call the sheet dates today belongs to the telecaller who made it, even if the lead was given to someone
    // else in the app after the sheet first named her (otherwise it shows in the wrong person's list).
    const ownerChanged = !!owner && owner !== L.ownerId && (!seen.includes(`telecaller ${tcRaw}`) || called === today);
    // The calling cells were emptied in the sheet (no date, telecaller or stage) though the row still has its
    // number: the call no longer counts. A call saved in the app is kept.
    const calledCleared = !called && !tcRaw && !stage && !!x.mobile && !!L.sheetCalledOn && !crmCall.get(L.id);
    const fuChanged = !!fu && !seen.includes(`follow-up "${fu}"`);
    const remChanged = !!rem && !seen.includes(`remarks: "${rem}"`);
    const segChanged = !!seg && seg !== (L.segment ?? "");
    const live = liveAppt.get(L.id);
    const apptChanged = isAppt && !!apptDay && (!live || live.apptDate !== apptDay || (!!slot && live.timeSlot !== slot));
    const live0 = live && (/1899/.test(live.timeSlot) ? { ...live, timeSlot: "" } : live);
    const apptReallyChanged = apptChanged && !(live0 && live0.apptDate === apptDay && (!slot || live0.timeSlot === slot));
    // The CRM has no number for this lead, but the sheet now has one: fill it in (linked to an earlier lead with it).
    const numberAdded = !L.mobile && !!x.mobile;
    // The outcome of the sheet's call (for the queue tabs), unless the CRM has its own call on or after that day.
    const sheetDay0 = called || L.sheetCalledOn || "";
    const crmDay0 = crmCall.get(L.id);
    const outcome = sheetDay0 && !(crmDay0 && crmDay0 >= sheetDay0) ? sheetOutcome(stage, rem) : null;
    const outcomeChanged = !!outcome && outcome !== L.lastOutcome;
    if (!calledChanged && !calledCleared && !callerChanged && !stageChanged && !ownerChanged && !fuChanged && !remChanged && !segChanged && !apptReallyChanged && !numberAdded && !outcomeChanged) continue;
    if (outcomeChanged) {
      ch.push({ field: "Outcome", from: L.lastOutcome ?? "", to: outcome! });
      set.lastOutcome = outcome;
    }
    if (numberAdded) {
      const holder = (byMobile.get(x.mobile!) ?? []).find((l) => !l.repeatOf && l.id !== L.id);
      ch.push({ field: "Mobile", from: "", to: x.mobile! });
      set.mobile = x.mobile;
      set.mobileRaw = null;
      if (holder) set.repeatOf = holder.id;
      else byMobile.set(x.mobile!, [{ ...L, mobile: x.mobile }]);
    }

    if (calledChanged) {
      ch.push({ field: "Called on (sheet)", from: L.sheetCalledOn ? dmy(L.sheetCalledOn) : "", to: dmy(called) });
      set.sheetCalledOn = called;
      set.sheetCallerId = owner ?? null;
      if (!L.lastCalledAt || L.lastCalledAt < atHour(called, 12)) set.lastCalledAt = atHour(called, 12);
    }
    if (calledCleared) {
      ch.push({ field: "Called on (sheet)", from: dmy(L.sheetCalledOn!), to: "(erased in the sheet)" });
      set.sheetCalledOn = null;
      set.sheetCallerId = null;
      set.lastCalledAt = null;
      if (L.doneOn === L.sheetCalledOn) { set.doneOn = null; set.doneBy = null; }
    }
    if (callerChanged) {
      ch.push({ field: "Called by (sheet)", from: nameOf.get(L.sheetCallerId ?? -1) ?? "", to: tcName(tcRaw) });
      set.sheetCallerId = owner;
    }
    if (stageChanged) { ch.push({ field: "Stage (sheet)", from: L.sheetStage ?? "", to: stage }); set.sheetStage = stage || null; }
    if (segChanged) { ch.push({ field: "Segment", from: L.segment ?? "", to: seg }); set.segment = seg; }
    if (remChanged) ch.push({ field: "Remarks", from: "", to: rem });

    // The CRM's own call on or after the sheet's call date is newer: keep what it decided.
    const crmDay = crmCall.get(L.id);
    const sheetDay = called || L.sheetCalledOn || "";
    if (crmDay && crmDay >= sheetDay && (ownerChanged || stageChanged || fuChanged || apptReallyChanged)) {
      plan.keptCrm.push({ leadId: L.id, row, mobile: L.mobile ?? "", crmCall: dmy(crmDay), sheet: [stage && `stage "${stage}"`, tcRaw && `telecaller ${tcRaw}`, called && `called ${dmy(called)}`, fu && `follow-up "${fu}"`].filter(Boolean).join(" · ") });
    } else {
      let newOwner: number | null = null;
      if (ownerChanged) {
        ch.push({ field: "Telecaller", from: nameOf.get(L.ownerId ?? -1) ?? "", to: tcName(tcRaw) });
        set.ownerId = owner;
        set.assignedAt = atHour(called || today);
        newOwner = owner;
      }
      let status = L.status;
      if (stageChanged || calledChanged) {
        const want = statusFor(stage, !!(called || L.sheetCalledOn || L.lastCalledAt), apptDay, today);
        // Already in step (e.g. the CRM has "Unreachable" and the sheet "Lost / Not Interested"): left as it is.
        const inStep = want && (stage === "Assigned" ? L.status === want : stageFor(L.status, stage) === stage && !DOWNSTREAM.includes(stage));
        if (want && !inStep && want !== L.status) status = want;
      }
      if (status !== L.status) {
        ch.push({ field: "Status", from: L.status, to: status });
        set.status = status;
        if (!OPEN.includes(status)) set.nextCallAt = null;
      }
      if (OPEN.includes(status) && fuChanged && fuDay) {
        const next = atHour(fuDay);
        // Same day already: the CRM's time of day is kept.
        if (!L.nextCallAt || istDate(L.nextCallAt) !== fuDay) { ch.push({ field: "Next call", from: fmt(L.nextCallAt), to: dmy(fuDay) }); set.nextCallAt = next; }
      } else if (fuChanged) ch.push({ field: "Follow-up (note only)", from: "", to: fu });
      if (calledChanged && called === today && (owner ?? L.ownerId)) { set.doneOn = today; set.doneBy = owner ?? L.ownerId; }

      // An open lead with no next call date is allowed only with a sheet row (Dashboard: "Sheet leads to sort out").
      if (L.sheetRow == null && !byRow.has(row)) set.sheetRow = row;
      const nextAfter = "nextCallAt" in set ? set.nextCallAt : L.nextCallAt;
      if (OPEN.includes(status) && !nextAfter && (L.sheetRow ?? set.sheetRow) == null) set.nextCallAt = new Date();

      let appt: LeadUpdate["appt"] = null;
      if (apptReallyChanged && (status === "Appointment booked" || status === "Exported to SolarOps")) {
        if (!live) {
          const exported = status === "Exported to SolarOps";
          appt = { create: { leadId: L.id, bookedBy: owner ?? L.ownerId ?? admin.id, apptDate: apptDay, timeSlot: slot, address: L.address ?? cell(r, "addr"), segment: seg || L.segment || "", status: exported ? "exported" : "booked", exportedAt: exported ? new Date() : null } };
          ch.push({ field: "Appointment", from: "", to: `${dmy(apptDay)} ${slot}`.trim() });
        } else if (live.status !== "exported") {
          appt = { update: live.id, apptDate: apptDay, timeSlot: slot || live.timeSlot };
          ch.push({ field: "Appointment", from: `${dmy(live.apptDate)} ${live.timeSlot}`.trim(), to: `${dmy(apptDay)} ${slot || live.timeSlot}`.trim() });
        } else ch.push({ field: "Visit date (note only: already with SolarOps)", from: dmy(live.apptDate), to: dmy(apptDay) });
      }
      plan.updates.push({ leadId: L.id, row, mobile: L.mobile ?? "", changes: ch, set, oldStatus: L.status, newOwner, note: ch.every((c) => c.field === "Outcome") ? null : sheetNote(r, called), appt });
      continue;
    }
    // Kept the CRM's call: still record what the sheet says, so it isn't reported again next time.
    if (ownerChanged) ch.push({ field: "Telecaller (note only)", from: "", to: tcRaw });
    if (fuChanged) ch.push({ field: "Follow-up (note only)", from: "", to: fu });
    plan.updates.push({ leadId: L.id, row, mobile: L.mobile ?? "", changes: ch, set, oldStatus: L.status, newOwner: null, note: ch.every((c) => c.field === "Outcome") ? null : sheetNote(r, called), appt: null });
  }
  return plan;
}

/** Writes a plan in one transaction. `userId`: who ran it (for the new-leads batch). */
export async function applyFetch(plan: FetchPlan, userId: number, label: string): Promise<{ updated: number; added: number; importId: number | null }> {
  const now = new Date();
  return db.transaction(async (tx) => {
    for (const u of plan.updates) {
      if (Object.keys(u.set).length) await tx.update(leads).set({ ...u.set, updatedAt: now }).where(eq(leads.id, u.leadId));
      const ev: (typeof leadEvents.$inferInsert)[] = [];
      if (u.set.status && u.set.status !== u.oldStatus) ev.push({ leadId: u.leadId, userId: null, at: now, type: "status_changed", oldValue: u.oldStatus, newValue: u.set.status });
      if (u.newOwner) ev.push({ leadId: u.leadId, userId: null, at: now, type: "assigned", newValue: String(u.newOwner) });
      if (u.note) ev.push({ leadId: u.leadId, userId: null, at: now, type: "edited", newValue: u.note });
      if (ev.length) await tx.insert(leadEvents).values(ev);
      if (u.appt && "create" in u.appt) await tx.insert(appointments).values(u.appt.create);
      else if (u.appt) await tx.update(appointments).set({ apptDate: u.appt.apptDate, timeSlot: u.appt.timeSlot, updatedAt: now }).where(eq(appointments.id, u.appt.update));
    }

    // The sheet's Lead ID wins: a lead the CRM numbered with the same ID gets the next free number instead.
    const claim = async (c: string, leadId: number | null) =>
      tx.execute(sql`update leads set sheet_lead_id = default where sheet_lead_id = ${c} and id is distinct from ${leadId}`);
    for (const x of plan.ids) {
      await claim(x.code, x.leadId);
      await tx.update(leads).set({ sheetLeadId: x.code }).where(eq(leads.id, x.leadId));
    }

    let importId: number | null = null;
    if (plan.fresh.length) {
      const [imp] = await tx
        .insert(imports)
        .values({ ...(await nextBatch(tx)), stateId: await stateIdByCode(SHEET_STATE), fileName: `Google Sheet "RS Maha Leads" (${label})`, source: "Sheet migration", uploadedBy: userId, sheetSyncedAt: now, sheetRows: "came from the sheet", rowsTotal: plan.fresh.length, rowsNew: plan.fresh.length })
        .returning({ id: imports.id });
      importId = imp.id;
      // First rows of a number before its repeats, so a repeat can point at its first lead.
      const firstOf = new Map<string, number>();
      for (const f of [...plan.fresh.filter((f) => !f.repeatOfMobile), ...plan.fresh.filter((f) => f.repeatOfMobile)]) {
        const repeatOf = f.values.repeatOf ?? (f.repeatOfMobile ? (firstOf.get(f.repeatOfMobile) ?? null) : null);
        if (f.values.sheetLeadId) await claim(f.values.sheetLeadId, null);
        const [got] = await tx.insert(leads).values({ ...f.values, importId: imp.id, repeatOf }).returning({ id: leads.id });
        if (f.mobile && !repeatOf) firstOf.set(f.mobile, got.id);
        const ev: (typeof leadEvents.$inferInsert)[] = [
          { leadId: got.id, userId, at: now, type: "created", newValue: `Google Sheet "RS Maha Leads", row ${f.row}` },
          { leadId: got.id, userId: null, at: now, type: "edited", newValue: f.note },
        ];
        if (f.values.ownerId) ev.push({ leadId: got.id, userId: null, at: now, type: "assigned", newValue: String(f.values.ownerId) });
        await tx.insert(leadEvents).values(ev);
        if (f.appt) await tx.insert(appointments).values({ ...f.appt, leadId: got.id });
      }
    }
    // New leads without an ID continue from the highest ID now in use.
    await tx.execute(sql`select setval('lead_code_seq', greatest((select last_value from lead_code_seq), coalesce((select max(substring(sheet_lead_id from '^RS-([0-9]+)$')::bigint) from leads), 1)))`);
    return { updated: plan.updates.length, added: plan.fresh.length, importId };
  });
}

/** "In progress → Not interested": how many leads each status change moves (for the report). */
export function statusSummary(plan: FetchPlan): Map<string, number> {
  const out = new Map<string, number>();
  for (const u of plan.updates) if (u.set.status) out.set(`${u.oldStatus} → ${u.set.status}`, (out.get(`${u.oldStatus} → ${u.set.status}`) ?? 0) + 1);
  return out;
}
