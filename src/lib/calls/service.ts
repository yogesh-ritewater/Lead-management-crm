// Lead page data and the actions on it: log a call, Mark as done, reassign, reopen (spec §4.4, §5).
import { and, asc, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { appointments, callerPresence, calls, dailyStats, db, districts, imports, leadEvents, leads, lookupValues, states, users } from "@/db";
import { isDay } from "@/lib/assign/rules";
import type { CurrentUser } from "@/lib/dal";
import { readMobile } from "@/lib/import/normalize";
import { addWorkDays, istDate, istDayStart } from "@/lib/day";
import { getQueue } from "@/lib/queue/service";
import { CLOSED, MAX_UNANSWERED, UNANSWERED, atIst, autoNextCall, ruleFor, type Outcome } from "./rules";

export class CallError extends Error {}

const ACTIVE_APPT = ["booked", "confirmed", "rescheduled", "exported"] as const;
/** Lead statuses on which the "confirm tomorrow's appointment" call happens. */
const APPT_STATUSES: string[] = ["Appointment booked", "Exported to SolarOps"];

export async function getLeadDetail(id: number, me: CurrentUser) {
  const [lead] = await db
    .select({
      lead: leads,
      district: districts.name,
      owner: users.name,
      batchNo: imports.batchNo,
      batchDate: imports.batchDate,
    })
    .from(leads)
    .leftJoin(imports, eq(imports.id, leads.importId))
    .leftJoin(districts, eq(districts.id, leads.districtId))
    .leftJoin(users, eq(users.id, leads.ownerId))
    .where(eq(leads.id, id));
  if (!lead) return null;
  if (me.role === "telecaller" && lead.lead.ownerId !== me.id) return null; // telecallers see only their own leads

  const [appt] = await db
    .select()
    .from(appointments)
    .where(and(eq(appointments.leadId, id), inArray(appointments.status, [...ACTIVE_APPT])))
    .orderBy(desc(appointments.id))
    .limit(1);

  const [callRows, eventRows, lookups, telecallers] = await Promise.all([
    db
      .select({ at: calls.calledAt, by: users.name, outcome: calls.outcome, reason: calls.reason, remarks: calls.remarks, next: calls.nextCallAt })
      .from(calls)
      .leftJoin(users, eq(users.id, calls.userId))
      .where(eq(calls.leadId, id)),
    db
      .select({ at: leadEvents.at, by: users.name, type: leadEvents.type, oldValue: leadEvents.oldValue, newValue: leadEvents.newValue })
      .from(leadEvents)
      .leftJoin(users, eq(users.id, leadEvents.userId))
      .where(eq(leadEvents.leadId, id)),
    db
      .select({ list: lookupValues.list, value: lookupValues.value })
      .from(lookupValues)
      .where(eq(lookupValues.isActive, true))
      .orderBy(asc(lookupValues.sortOrder)),
    me.role === "telecaller"
      ? Promise.resolve([])
      : db
          .select({ id: users.id, name: users.name })
          .from(users)
          .where(and(eq(users.role, "telecaller"), eq(users.isActive, true)))
          .orderBy(asc(users.name)),
  ]);

  // Names for "Assigned to …" in the history. Looked up for every viewer (a telecaller gets no telecaller list
  // above), and inactive users too, so an old assignment still shows a name rather than a user id.
  const assignedIds = [...new Set(eventRows.filter((e) => e.type === "assigned").map((e) => Number(e.newValue)).filter(Number.isInteger))];
  const names = new Map(
    (assignedIds.length ? await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, assignedIds)) : []).map(
      (u) => [String(u.id), u.name],
    ),
  );
  const history = [
    ...callRows.map((c) => ({ kind: "call" as const, ...c })),
    ...eventRows.map((e) => ({ kind: "event" as const, ...e })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());

  const lists: Record<string, string[]> = {};
  for (const l of lookups) (lists[l.list] ??= []).push(l.value);

  const today = istDate();
  const L = lead.lead;
  return {
    lead: L,
    district: lead.district,
    owner: lead.owner,
    batch: lead.batchNo ? { no: lead.batchNo, date: lead.batchDate! } : null,
    appointment: appt ?? null,
    confirmMode: APPT_STATUSES.includes(L.status) && !!appt,
    closed: CLOSED.includes(L.status),
    calledToday: !!L.lastCalledAt && L.lastCalledAt >= istDayStart(today),
    doneToday: L.doneOn === today,
    history,
    lists,
    telecallers,
    eventLabel: (type: string, oldV: string | null, newV: string | null) => {
      if (type === "assigned") return `Assigned to ${names.get(newV ?? "") ?? newV ?? "—"}`;
      if (type === "status_changed") return `Status ${oldV} → ${newV}`;
      if (type === "reopened") return `Reopened (${oldV} → ${newV})`;
      if (type === "marked_done") return "Marked as done";
      if (type === "created") return `Imported from ${newV}`;
      return newV ?? type;
    },
  };
}

export type CallInput = {
  leadId: number;
  outcome: Outcome;
  date?: string; // YYYY-MM-DD
  time?: string; // HH:MM
  apptDate?: string;
  slot?: string;
  address?: string;
  segment?: string;
  reason?: string;
  installer?: string;
  remarks?: string;
};

export async function saveCall(input: CallInput, me: CurrentUser) {
  const today = istDate();
  return db.transaction(async (tx) => {
    const [L] = await tx.select().from(leads).where(eq(leads.id, input.leadId)).for("update");
    if (!L) throw new CallError("Lead not found.");
    if (me.role === "telecaller" && L.ownerId !== me.id) throw new CallError("This lead is not in your list.");
    if (CLOSED.includes(L.status)) throw new CallError("This lead is closed. Only a manager can reopen it.");

    const [appt] = await tx
      .select()
      .from(appointments)
      .where(and(eq(appointments.leadId, L.id), inArray(appointments.status, [...ACTIVE_APPT])))
      .orderBy(desc(appointments.id))
      .limit(1);
    const confirm = APPT_STATUSES.includes(L.status) && !!appt;
    if (L.status === "Exported to SolarOps" && !confirm) throw new CallError("This lead was handed over to SolarOps.");
    const rule = ruleFor(input.outcome, confirm);
    if (!rule) throw new CallError("Pick an outcome.");

    const attempts = L.attempts + 1;
    let status = rule.status ?? L.status;
    let nextCallAt: Date | null = L.nextCallAt;
    const reason = input.reason?.trim() || input.installer?.trim() || null;

    if (rule.need === "date") {
      if (!input.date) throw new CallError("Choose the next call date.");
      if (input.date < today) throw new CallError("The next call date can't be in the past.");
      nextCallAt = atIst(input.date, input.time || "10:00");
    } else if (rule.need === "appointment") {
      if (!input.apptDate || !input.slot || !input.address?.trim() || !input.segment)
        throw new CallError("Fill in the appointment date, time slot, address and segment.");
      if (!isDay(input.apptDate)) throw new CallError("The appointment date is not a valid date."); // any day, earlier ones too
      nextCallAt = null;
    } else if (rule.need === "reason" && !reason) {
      throw new CallError("Choose a reason.");
    }

    if (UNANSWERED.includes(input.outcome)) {
      if (!confirm) {
        // Unanswered calls in a row before this one (her earlier app calls, newest first, until one got through).
        const recent = await tx
          .select({ outcome: calls.outcome })
          .from(calls)
          .where(eq(calls.leadId, L.id))
          .orderBy(desc(calls.calledAt))
          .limit(MAX_UNANSWERED);
        const inARow = recent.findIndex((c) => !UNANSWERED.includes(c.outcome as Outcome));
        const before = inARow === -1 ? recent.length : inARow;
        if (before + 1 >= MAX_UNANSWERED) {
          status = "Unreachable"; // the 3rd unanswered call: out of her list
          nextCallAt = null;
        } else {
          status = "In progress";
          nextCallAt = autoNextCall(today, attempts);
        }
      }
    } else if (rule.status && CLOSED.includes(rule.status)) {
      nextCallAt = null;
    }

    // Appointments
    if (input.outcome === "Appointment booked") {
      await tx.insert(appointments).values({
        leadId: L.id,
        bookedBy: me.id,
        apptDate: input.apptDate!,
        timeSlot: input.slot!,
        address: input.address!.trim(),
        segment: input.segment!,
      });
    } else if (confirm && appt) {
      // After export the change is flagged so the coordinator updates SolarOps (spec 4.5).
      const flag = appt.exportedAt ? { changedAfterExport: new Date() } : {};
      if (input.outcome === "Confirmed")
        await tx
          .update(appointments)
          .set({ confirmedAt: new Date(), ...(appt.exportedAt ? {} : { status: "confirmed" as const }) })
          .where(eq(appointments.id, appt.id));
      if (input.outcome === "Rescheduled")
        await tx
          .update(appointments)
          .set({
            status: "rescheduled",
            confirmedAt: null,
            apptDate: input.apptDate!,
            timeSlot: input.slot!,
            address: input.address!.trim(),
            segment: input.segment!,
            ...flag,
          })
          .where(eq(appointments.id, appt.id));
      if (input.outcome === "Cancelled")
        await tx.update(appointments).set({ status: "cancelled", ...flag }).where(eq(appointments.id, appt.id));
    }

    const now = new Date();
    await tx.insert(calls).values({
      leadId: L.id,
      userId: me.id,
      calledAt: now,
      outcome: input.outcome,
      reason,
      remarks: input.remarks?.trim() || null,
      nextCallAt,
    });
    await tx
      .update(leads)
      .set({
        status,
        nextCallAt,
        attempts,
        lastOutcome: input.outcome,
        lastCalledAt: now,
        segment: input.segment || L.segment,
        address: input.outcome === "Appointment booked" ? input.address!.trim() : L.address,
      })
      .where(eq(leads.id, L.id));
    if (status !== L.status)
      await tx.insert(leadEvents).values({ leadId: L.id, userId: me.id, type: "status_changed", oldValue: L.status, newValue: status });

    // Today's counters for the dashboard (calls count when saved, spec §4.4).
    const connected = UNANSWERED.includes(input.outcome) ? 0 : 1;
    const booked = input.outcome === "Appointment booked" ? 1 : 0;
    const [u] = await tx.select({ target: users.dailyTarget }).from(users).where(eq(users.id, me.id));
    await tx
      .insert(dailyStats)
      .values({ userId: me.id, date: today, target: u?.target ?? 150, callsMade: 1, connected, appointments: booked })
      .onConflictDoUpdate({
        target: [dailyStats.userId, dailyStats.date],
        set: {
          callsMade: sql`${dailyStats.callsMade} + 1`,
          connected: sql`${dailyStats.connected} + ${connected}`,
          appointments: sql`${dailyStats.appointments} + ${booked}`,
        },
      });

    return { status, nextCallAt };
  });
}

/**
 * Mark as done: runs right after a call is saved (Save also finishes the lead).
 * Saving the same lead twice in a day is fine: it is only marked and logged once.
 */
export async function markDone(leadId: number, me: CurrentUser): Promise<void> {
  const today = istDate();
  const done = await db
    .update(leads)
    .set({ doneOn: today, doneBy: me.id })
    .where(
      and(
        eq(leads.id, leadId),
        gte(leads.lastCalledAt, istDayStart(today)),
        sql`${leads.doneOn} is distinct from ${today}`,
      ),
    )
    .returning({ id: leads.id });
  if (done.length) await db.insert(leadEvents).values({ leadId, userId: me.id, type: "marked_done" });
}

/**
 * The telecaller's next lead in today's queue (for a lead not opened from a list). Builds her whole queue, so it is
 * slow (about half a second or more): Save & next uses the list the lead was opened from instead whenever it can.
 */
export async function nextInQueue(me: CurrentUser, leadId: number): Promise<number | null> {
  if (me.role !== "telecaller") return null;
  const q = await getQueue(me.id, istDate());
  const s = q.sections;
  // Same order as Today's calls: new assigned leads, rescheduled calls, appointment confirmation.
  const next = [...s.fresh, ...s.dueToday, ...s.confirm].find((l) => l.id !== leadId);
  return next?.id ?? null;
}

/** Manager or admin moves one lead to another telecaller (or back to Unassigned). */
export async function reassign(leadId: number, ownerId: number | null, me: CurrentUser) {
  const [L] = await db.select({ ownerId: leads.ownerId }).from(leads).where(eq(leads.id, leadId));
  if (!L || L.ownerId === ownerId) return;
  await db.update(leads).set({ ownerId, assignedAt: ownerId ? new Date() : null }).where(eq(leads.id, leadId));
  await db.insert(leadEvents).values({
    leadId,
    userId: me.id,
    type: "assigned",
    oldValue: L.ownerId ? String(L.ownerId) : null,
    newValue: ownerId ? String(ownerId) : "Unassigned",
  });
}

/**
 * Manager or admin types the right number for a lead: one whose number in the file could not be read,
 * or one with a wrong number. Blocked when another lead already has that number.
 */
export async function setMobile(leadId: number, typed: string, me: CurrentUser) {
  const m = readMobile(typed);
  if (m.company) throw new CallError("That is the company's own number.");
  if (!m.mobile || m.others.length) throw new CallError("Type one 10-digit mobile number starting with 6, 7, 8 or 9.");
  const [L] = await db.select({ mobile: leads.mobile, raw: leads.mobileRaw }).from(leads).where(eq(leads.id, leadId));
  if (!L) throw new CallError("Lead not found.");
  if (L.mobile === m.mobile) return;
  const [other] = await db.select({ id: leads.id }).from(leads).where(eq(leads.mobile, m.mobile));
  if (other) throw new CallError(`Lead ${other.id} already has ${m.mobile}. Open that lead instead; this one may be a duplicate.`);
  const was = L.mobile ?? (L.raw ? `"${L.raw}"` : "no number");
  await db
    .update(leads)
    // keep what the file said, so it can always be checked
    .set({ mobile: m.mobile, mobileRaw: L.raw ?? L.mobile })
    .where(eq(leads.id, leadId));
  await db.insert(leadEvents).values({
    leadId,
    userId: me.id,
    type: "edited",
    oldValue: L.mobile,
    newValue: `Mobile number changed from ${was} to ${m.mobile}`,
  });
}

export type DetailsInput = {
  leadId: number;
  name: string;
  stateId: number;
  districtId: number | null;
  address: string;
  segment: string;
  units: string;
  bill: string;
  consumerNo: string;
};

/**
 * Customer details the telecaller learned on the call (name, state, district, address…), or a manager's
 * correction. A telecaller may change only her own leads. Every change is written to the lead's history.
 * A later sheet upload does not overwrite these fields on a lead the CRM already has.
 */
export async function updateDetails(input: DetailsInput, me: CurrentUser) {
  const [L] = await db
    .select({
      ownerId: leads.ownerId, name: leads.consumerName, first: leads.firstName, stateId: leads.stateId, districtId: leads.districtId,
      districtRaw: leads.districtRaw, address: leads.address, segment: leads.segment, units: leads.units, bill: leads.billAmount,
      consumerNo: leads.electricityConsumerNo,
    })
    .from(leads)
    .where(eq(leads.id, input.leadId));
  if (!L) throw new CallError("Lead not found.");
  if (me.role === "telecaller" && L.ownerId !== me.id) throw new CallError("This lead is not in your list.");

  const clean = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 300) || null;
  const number = (s: string, what: string) => {
    const t = s.replace(/[,₹\s]/g, "");
    if (!t) return null;
    if (!/^\d+(\.\d+)?$/.test(t) || Number(t) > 10_000_000) throw new CallError(`${what}: type a number.`);
    return String(Number(t));
  };

  const [st] = await db.select({ id: states.id, name: states.name }).from(states).where(eq(states.id, input.stateId));
  if (!st) throw new CallError("Pick a state.");
  let districtName: string | null = null;
  if (input.districtId) {
    const [d] = await db.select({ stateId: districts.stateId, name: districts.name }).from(districts).where(eq(districts.id, input.districtId));
    if (!d || d.stateId !== st.id) throw new CallError("That district is not in the chosen state.");
    districtName = d.name;
  }

  const next = {
    name: clean(input.name),
    address: clean(input.address),
    segment: clean(input.segment),
    units: number(input.units, "Units"),
    bill: number(input.bill, "Bill"),
    consumerNo: clean(input.consumerNo),
  };
  const oldName = L.name ?? L.first;
  const set: Partial<typeof leads.$inferInsert> = {};
  const said: string[] = [];
  const note = (field: string, from: unknown, to: unknown) => said.push(`${field} "${from ?? ""}" → "${to ?? ""}"`);
  const num = (v: string | null) => (v == null ? null : String(Number(v)));

  if (next.name !== oldName) { set.consumerName = next.name; note("Name", oldName, next.name); }
  const [oldState] = st.id !== L.stateId ? await db.select({ name: states.name }).from(states).where(eq(states.id, L.stateId)) : [];
  if (st.id !== L.stateId) { set.stateId = st.id; note("State", oldState?.name, st.name); }
  if ((input.districtId ?? null) !== L.districtId || (input.districtId && L.districtRaw)) {
    const [oldD] = L.districtId ? await db.select({ name: districts.name }).from(districts).where(eq(districts.id, L.districtId)) : [];
    const from = oldD?.name ?? L.districtRaw;
    if ((input.districtId ?? null) !== L.districtId) note("District", from, districtName);
    set.districtId = input.districtId ?? null;
    // A district picked from the list replaces the unrecognised spelling from the sheet.
    if (input.districtId) set.districtRaw = null;
  }
  if (next.address !== L.address) { set.address = next.address; note("Address", L.address, next.address); }
  if (next.segment !== L.segment) { set.segment = next.segment; note("Segment", L.segment, next.segment); }
  if (next.units !== num(L.units)) { set.units = next.units; note("Units", num(L.units), next.units); }
  if (next.bill !== num(L.bill)) { set.billAmount = next.bill; note("Bill", num(L.bill), next.bill); }
  if (next.consumerNo !== L.consumerNo) { set.electricityConsumerNo = next.consumerNo; note("Consumer no.", L.consumerNo, next.consumerNo); }
  if (!Object.keys(set).length) return false;
  // Only housekeeping changed (the sheet's district spelling dropped, the district itself the same): save it,
  // but write no history line — there is nothing the customer told her.
  if (!said.length) {
    await db.update(leads).set(set).where(eq(leads.id, input.leadId));
    return false;
  }

  await db.transaction(async (tx) => {
    await tx.update(leads).set(set).where(eq(leads.id, input.leadId));
    await tx.insert(leadEvents).values({ leadId: input.leadId, userId: me.id, type: "edited", newValue: `Details updated: ${said.join(" · ")}` });
  });
  return true;
}

/** Only a manager can reopen a closed lead (spec §5). It goes back to Unassigned as New. */
export async function reopen(leadId: number, me: CurrentUser) {
  const [L] = await db.select({ status: leads.status }).from(leads).where(eq(leads.id, leadId));
  if (!L || !CLOSED.includes(L.status)) return;
  await db
    .update(leads)
    .set({ status: "New", ownerId: null, assignedAt: null, nextCallAt: new Date(), doneOn: null, doneBy: null })
    .where(eq(leads.id, leadId));
  await db.insert(leadEvents).values({ leadId, userId: me.id, type: "reopened", oldValue: L.status, newValue: "New (unassigned)" });
}

/**
 * Manager/admin: delete a lead for good, with its calls, appointments and history.
 * Leads that pointed to it as "same number as an earlier row" are unlinked, not deleted.
 */
export async function deleteLeads(leadIds: number[]) {
  const wanted = [...new Set(leadIds.filter((x) => Number.isInteger(x) && x > 0))].slice(0, 1000);
  if (!wanted.length) return 0;
  return db.transaction(async (tx) => {
    const ids = (await tx.select({ id: leads.id }).from(leads).where(inArray(leads.id, wanted)).for("update")).map((x) => x.id);
    if (!ids.length) return 0;
    await tx.update(leads).set({ repeatOf: null }).where(inArray(leads.repeatOf, ids));
    await tx.update(callerPresence).set({ leadId: null }).where(inArray(callerPresence.leadId, ids));
    await tx.delete(leadEvents).where(inArray(leadEvents.leadId, ids));
    await tx.delete(calls).where(inArray(calls.leadId, ids));
    await tx.delete(appointments).where(inArray(appointments.leadId, ids));
    await tx.delete(leads).where(inArray(leads.id, ids));
    return ids.length;
  });
}

export const nextWorkDay = () => addWorkDays(istDate(), 1);

/** Records that a telecaller has this lead open (called by her lead page every 30 seconds). */
export async function notePresence(userId: number, leadId: number) {
  await db
    .insert(callerPresence)
    .values({ userId, leadId })
    .onConflictDoUpdate({
      target: callerPresence.userId,
      // "since" restarts only when she moves to another lead.
      set: {
        leadId,
        seenAt: sql`now()`,
        since: sql`case when ${callerPresence.leadId} = ${leadId} then ${callerPresence.since} else now() end`,
      },
    });
}

/** She left the lead page: no lead open, unless she has already opened another one. */
/**
 * This user has the CRM open (a telecaller: on a page that is not a lead, so active but not on a call).
 * Leaving a lead already clears it; this keeps "last seen" fresh while she is between leads.
 */
export async function noteActive(userId: number) {
  await db
    .insert(callerPresence)
    .values({ userId, leadId: null })
    .onConflictDoUpdate({
      target: callerPresence.userId,
      set: {
        leadId: null,
        seenAt: sql`now()`,
        since: sql`case when ${callerPresence.leadId} is null and ${callerPresence.seenAt} > now() - interval '90 seconds' then ${callerPresence.since} else now() end`,
      },
    });
}

export async function clearPresence(userId: number, leadId: number) {
  await db
    .update(callerPresence)
    .set({ leadId: null, seenAt: sql`now()` })
    .where(and(eq(callerPresence.userId, userId), eq(callerPresence.leadId, leadId)));
}
