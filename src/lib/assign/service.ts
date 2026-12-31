// Daily assignment (spec v2 §4.2 and §4.8): the "Assign today" numbers, the assignment itself,
// leave, take-back and sharing callbacks. All reads and writes for one IST day.
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, lte, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { appointments, callerPresence, dailyStats, db, districts, leadEvents, leads, states, telecallerDistricts, users } from "@/db";
import { addWorkDays, istDate, istDayEnd, istDayStart } from "@/lib/day";
import { currentStateId, inState } from "@/lib/state";
import { ownSheetCall } from "@/lib/calls/sheet";
import { sourceGroup, sourceText } from "@/lib/lead-source";
import { PREFERRED_SOURCES, readSource, sourceIs, type Availability, type DateRange, type PreferredSource } from "./rules";

/** Open statuses that come back as callbacks on their next call date. */
export const CALLBACK_STATUSES = ["In progress", "Callback scheduled"] as const;

export type PlanRow = {
  id: number;
  name: string;
  target: number;
  onLeave: boolean;
  yesterday: { day: string; made: number; target: number };
  overdue: number;
  dueToday: number;
  confirm: number;
  callbacks: number; // overdue + due today + appointments to confirm
  leftFromYesterday: number; // new leads given earlier, not called yet
  newToday: number; // leads a manager gave her today from Assign today, not called yet
  uncalledToday: number; // of those, never called in the app or the sheet: what assigning again clears
  alreadyInList: number;
  callsMade: number;
  room: number; // target − calls made − already in list
  toGive: number; // suggested: room, or 0 on leave or on old leads
  districts: string[]; // the districts she covers (Telecaller districts)
  preferredSource: PreferredSource | null; // given first when assigning (optional)
  oldCalls: boolean; // the switch on Assign today is off: she gets old leads on Recall old leads, no new ones here
};

export async function getPlan(day: string): Promise<{ rows: PlanRow[]; unassigned: number }> {
  const start = istDayStart(day);
  const end = istDayEnd(day);
  const prev = addWorkDays(day, -1);
  const tomorrow = addWorkDays(day, 1);

  const tcs = await db
    .select({ id: users.id, name: users.name, target: users.dailyTarget, preferredSource: users.preferredSource, oldCalls: users.oldCalls })
    .from(users)
    .where(and(eq(users.role, "telecaller"), eq(users.isActive, true)))
    .orderBy(asc(users.name));
  const ids = tcs.map((t) => t.id);
  if (!ids.length) return { rows: [], unassigned: await countUnassigned() };

  const callbackSet = sql`${leads.status} in ('In progress','Callback scheduled')`;
  const leadCounts = await db
    .select({
      owner: leads.ownerId,
      overdue: sql<number>`count(*) filter (where ${callbackSet} and ${leads.nextCallAt} < ${start})`.mapWith(Number),
      dueToday:
        sql<number>`count(*) filter (where ${callbackSet} and ${leads.nextCallAt} >= ${start} and ${leads.nextCallAt} < ${end})`.mapWith(
          Number,
        ),
      left: sql<number>`count(*) filter (where ${leads.status} = 'New' and ${leads.assignedAt} < ${start})`.mapWith(
        Number,
      ),
      // Columns written as "leads"."id": inside the subquery, Drizzle's bare "id" would mean lead_events.id.
      // Given today = leads a manager gave her for this day (today, or ahead for tomorrow) that she has not called yet. Called leads
      // show in "Calls made" instead; leads the sheet refresh moved to her are not counted at all.
      today: sql<number>`count(*) filter (where ${leads.status} = 'New' and ${leads.assignedAt} >= ${start} and ${leads.assignedAt} < ${end}
          and ${leads.attempts} = 0 and ${leads.lastCalledAt} is null and ${leads.sheetCalledOn} is null
          and exists (select 1 from lead_events e where e.lead_id = "leads"."id" and e.type = 'assigned'
            and e.user_id is not null and e.new_value = "leads"."owner_id"::text))`.mapWith(Number),
      uncalled: sql<number>`count(*) filter (where ${leads.status} = 'New' and ${leads.attempts} = 0 and ${leads.lastCalledAt} is null
        and ${leads.sheetCalledOn} is null and ${leads.assignedAt} >= ${start} and ${leads.assignedAt} < ${end})`.mapWith(Number),
    })
    .from(leads)
    .where(and(inArray(leads.ownerId, ids), await inState()))
    .groupBy(leads.ownerId);

  const confirmCounts = await db
    .select({ owner: leads.ownerId, n: sql<number>`count(*)`.mapWith(Number) })
    .from(appointments)
    .innerJoin(leads, eq(leads.id, appointments.leadId))
    .where(and(inArray(leads.ownerId, ids), await inState(), gt(appointments.apptDate, day), lte(appointments.apptDate, tomorrow), inArray(appointments.status, ["booked", "rescheduled", "exported"]), isNull(appointments.confirmedAt)))
    .groupBy(leads.ownerId);

  // App calls plus the call recorded in the Google Sheet (one per lead, counted on its "Called on" day).
  const prevStart = istDayStart(prev);
  const callCounts = (
    await db.execute<{ user: number; today: string; prev: string }>(sql`
      select c.user_id as "user",
        count(*) filter (where c.at >= ${start} and c.at < ${end}) as today,
        count(*) filter (where c.at >= ${prevStart} and c.at < ${istDayEnd(prev)}) as prev
      from (
        select user_id, called_at as at from calls where called_at >= ${prevStart}
        union all
        select sheet_caller_id, (sheet_called_on::timestamp at time zone 'Asia/Kolkata') + interval '12 hours'
        from leads where sheet_called_on >= ${prev}::date and sheet_caller_id is not null and ${ownSheetCall("leads")}
      ) c
      where c.user_id = any(${`{${ids.join(",")}}`}::int[])
      group by c.user_id`)
  ).rows.map((r) => ({ user: Number(r.user), today: Number(r.today), prev: Number(r.prev) }));

  const covers = await db
    .select({ userId: telecallerDistricts.userId, name: districts.name })
    .from(telecallerDistricts)
    .innerJoin(districts, eq(districts.id, telecallerDistricts.districtId))
    .where(and(inArray(telecallerDistricts.userId, ids), await inState(districts.stateId)))
    .orderBy(asc(districts.name));

  const stats = await db
    .select()
    .from(dailyStats)
    .where(and(inArray(dailyStats.userId, ids), inArray(dailyStats.date, [day, prev])));

  const rows = tcs.map((t): PlanRow => {
    const l = leadCounts.find((x) => x.owner === t.id);
    const c = callCounts.find((x) => x.user === t.id);
    const today = stats.find((s) => s.userId === t.id && s.date === day);
    const before = stats.find((s) => s.userId === t.id && s.date === prev);
    const overdue = l?.overdue ?? 0;
    const dueToday = l?.dueToday ?? 0;
    const confirm = confirmCounts.find((x) => x.owner === t.id)?.n ?? 0;
    const callbacks = overdue + dueToday + confirm;
    const leftFromYesterday = l?.left ?? 0;
    const newToday = l?.today ?? 0;
    const alreadyInList = callbacks + leftFromYesterday + newToday;
    const callsMade = c?.today ?? 0;
    const onLeave = today?.onLeave ?? false;
    // Suggest her daily target less what she still has to call from today (Given today) and the calls already made.
    const room = Math.max(0, t.target - newToday - callsMade);
    return {
      ...t,
      onLeave,
      yesterday: { day: prev, made: Math.max(before?.callsMade ?? 0, c?.prev ?? 0), target: before?.target ?? t.target },
      overdue,
      dueToday,
      confirm,
      callbacks,
      leftFromYesterday,
      newToday,
      uncalledToday: l?.uncalled ?? 0,
      alreadyInList,
      callsMade,
      room,
      toGive: onLeave || t.oldCalls ? 0 : room,
      districts: covers.filter((c) => c.userId === t.id).map((c) => c.name),
      preferredSource: readSource(t.preferredSource),
    };
  });
  return { rows, unassigned: await countUnassigned() };
}

export async function countUnassigned() {
  // Leads without a valid number wait under Unassigned → Needs a number until someone fixes it.
  return db.$count(leads, and(isNull(leads.ownerId), eq(leads.status, "New"), isNotNull(leads.mobile), isNull(leads.repeatOf), await inState()));
}

/**
 * Unassigned, callable leads whose lead date falls in the range, in one state (null = every state).
 * Leads with no lead date are always in: they are "unmapped" and shared out like leads with no district.
 * Leads with no number are never in (they wait under Leads → Needs a number).
 */
function poolWhere(range: DateRange, stateId: number | null): SQL {
  const dated = and(
    range.from ? gte(leads.leadDate, range.from) : undefined,
    range.to ? lte(leads.leadDate, range.to) : undefined,
  );
  return and(
    stateId ? eq(leads.stateId, stateId) : undefined,
    isNull(leads.ownerId),
    eq(leads.status, "New"),
    isNotNull(leads.mobile),
    isNull(leads.repeatOf),
    dated ? or(dated, isNull(leads.leadDate)) : undefined,
  )!;
}

/** Unassigned leads in the range: in all, per district (dated leads only), and how many have no lead date. */
export async function availability(
  range: DateRange,
): Promise<Availability & { noDate: number; sources: { source: PreferredSource; n: number }[] }> {
  const sid = await currentStateId();
  const [total, perDistrict, noDate, bySource] = await Promise.all([
    db.$count(leads, poolWhere(range, sid)),
    db
      .select({ id: districts.id, name: districts.name, n: sql<number>`count(*)`.mapWith(Number) })
      .from(leads)
      .innerJoin(districts, eq(districts.id, leads.districtId))
      .where(and(poolWhere(range, sid), isNotNull(leads.leadDate)))
      .groupBy(districts.id, districts.name)
      .orderBy(asc(districts.name)),
    db.$count(leads, and(poolWhere(range, sid), isNull(leads.leadDate))),
    db
      .select({ g: sourceGroup, n: sql<number>`count(*)`.mapWith(Number) })
      .from(leads)
      .where(poolWhere(range, sid))
      .groupBy(sql`1`),
  ]);
  // The Lead source choices on Assign today: every source a telecaller can be given first, with how many unassigned
  // leads of it there are now (most first), so the list follows the data.
  const count = new Map(bySource.map((r) => [r.g, r.n]));
  const sources = PREFERRED_SOURCES.map((source) => ({ source, n: count.get(source) ?? 0 })).sort((a, b) => b.n - a.n);
  return { total, districts: perDistrict, noDate, sources };
}

export class AssignError extends Error {}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const intArray = (ids: number[]) => sql`${`{${ids.join(",")}}`}::int[]`;

export type PlanItem = { userId: number; count: number };
export type Picked = { byUser: Map<number, number[]>; own: Map<number, number> };

/**
 * Picks the leads for a plan in blocks, newest lead date first, in the plan's order (the Assign today table):
 * the 1st telecaller takes the first N leads, the 2nd the next M, and so on.
 * A telecaller with districts set (Telecaller districts) only takes leads from her districts and unmapped leads
 * (no district or no lead date); one with no districts set takes any lead.
 * Gives up to each person's number; fewer when there are not enough leads she may take
 * (own = how many came from her districts).
 * With lock = true the rows are locked (SKIP LOCKED) so two managers never pick the same lead.
 */
/**
 * "Clear today's leads, then assign": the leads given to these people today that they have not called yet.
 * They are taken back first (see clearToday) and go into the pool again, so the fresh set may include them.
 * With "Assign more" nothing is cleared and the new leads are added on top.
 */
/** The day's uncalled leads of these people (today's, or those already given for tomorrow). */
function redoToday(userIds: number[], day = istDate()) {
  return sql`owner_id = any(${intArray(userIds)}) and status = 'New' and attempts = 0 and last_called_at is null
    and sheet_called_on is null and assigned_at >= ${istDayStart(day)} and assigned_at < ${istDayEnd(day)}`;
}

/** Takes back today's uncalled leads of these people (back to Unassigned), before their fresh set is given. */
async function clearToday(tx: Tx, userIds: number[], actorId: number, day = istDate()) {
  if (!userIds.length) return 0;
  const back = (
    await tx.execute<{ id: number; owner_id: number }>(sql`
      update leads set owner_id = null, assigned_at = null where ${redoToday(userIds, day)} returning id, owner_id`)
  ).rows;
  if (back.length)
    await tx.insert(leadEvents).values(
      back.map((b) => ({
        leadId: Number(b.id),
        userId: actorId,
        type: "assigned" as const,
        oldValue: String(b.owner_id),
        newValue: "Unassigned (assigned again today)",
      })),
    );
  return back.length;
}

/** Remove button in the popup: takes back today's uncalled leads of one telecaller now, without giving new ones. */
export async function removeToday(userId: number, actorId: number, day = istDate()) {
  return db.transaction((tx) => clearToday(tx, [userId], actorId, day));
}

async function pick(
  tx: Tx,
  plan: PlanItem[],
  range: DateRange,
  lock: boolean,
  stateId: number | null,
  clearUsers: number[] = [],
  day = istDate(),
): Promise<Picked> {
  const wanted = plan.filter((p) => p.count > 0);
  const byUser = new Map<number, number[]>(wanted.map((p) => [p.userId, []]));
  const own = new Map<number, number>(wanted.map((p) => [p.userId, 0]));
  if (!wanted.length) return { byUser, own };
  const ids = wanted.map((p) => p.userId);

  const links = await tx
    .select({ userId: telecallerDistricts.userId, districtId: telecallerDistricts.districtId })
    .from(telecallerDistricts)
    .where(inArray(telecallerDistricts.userId, ids));
  const prefs = await tx.select({ id: users.id, src: users.preferredSource }).from(users).where(inArray(users.id, ids));
  const prefOf = new Map(prefs.map((u) => [u.id, readSource(u.src)]));
  const mine = new Map<number, Set<number>>();
  for (const l of links) mine.set(l.userId, (mine.get(l.userId) ?? new Set()).add(l.districtId));

  const pool = (
    // A lead counts for its district even without a lead date (as on the Telecaller districts page).
    await tx.execute<{ id: number; district_id: number | null; source_group: string | null }>(sql`
      select id, district_id, ${sourceGroup} as source_group from leads
      where (owner_id is null ${clearUsers.length ? sql`or (${redoToday(clearUsers, day)})` : sql``})
        and status = 'New' and mobile is not null and repeat_of is null
        ${range.from ? sql`and (lead_date >= ${range.from} or lead_date is null)` : sql``}
        ${range.to ? sql`and (lead_date <= ${range.to} or lead_date is null)` : sql``}
        ${stateId ? sql`and state_id = ${stateId}` : sql``}
      order by lead_date desc nulls last, id desc
      ${lock ? sql`for update skip locked` : sql``}`)
  ).rows;

  // 1. Her districts first: each person takes the newest free leads of the districts she covers.
  // 2. Then the shared leads, newest first, one person at a time: leads with no district, and leads of a
  //    district nobody in this plan covers. Someone with no districts ticked can take any free lead.
  // 3. Only then, if there is still room, leads of districts another person covers.
  const covered = new Set<number>();
  for (const p of wanted) for (const d of mine.get(p.userId) ?? []) covered.add(d);
  const taken = new Set<number>();
  const districtOf = (r: { district_id: number | null }) => (r.district_id ? Number(r.district_id) : null);
  // bySource: only leads of her chosen lead source (a first pass, before the same pass with any source).
  const take = (p: PlanItem, ok: (d: number | null) => boolean, isOwn: boolean, bySource = false) => {
    const list = byUser.get(p.userId)!;
    const src = prefOf.get(p.userId) ?? null;
    if (bySource && !src) return;
    for (const r of pool) {
      if (list.length >= p.count) break;
      const id = Number(r.id);
      if (taken.has(id) || !ok(districtOf(r))) continue;
      if (bySource && !sourceIs(r.source_group, src!)) continue;
      taken.add(id);
      list.push(id);
      if (isOwn) own.set(p.userId, own.get(p.userId)! + 1);
    }
  };
  // 0. Her chosen lead source first (Assign today → Lead source), within the same district rules as 1 and 2;
  //    other sources only fill the room left.
  const ownOk = (p: PlanItem) => { const ds = mine.get(p.userId); return (d: number | null) => !!ds?.size && d !== null && ds.has(d); };
  const sharedOk = (p: PlanItem) => { const ds = mine.get(p.userId); return (d: number | null) => !ds?.size || d === null || !covered.has(d); };
  for (const p of wanted) take(p, ownOk(p), true, true);
  for (const p of wanted) take(p, sharedOk(p), false, true);
  for (const p of wanted) take(p, ownOk(p), true);
  for (const p of wanted) take(p, sharedOk(p), false);
  // 3. Still room: any lead left, including other people's districts (after they had theirs).
  for (const p of wanted) take(p, () => true, false, true);
  for (const p of wanted) take(p, () => true, false);
  return { byUser, own };
}

/** Writes owners for exact lead ids. Every lead must still be unassigned, callable and in the range, or nothing is written. */
async function give(tx: Tx, byUser: Map<number, number[]>, actorId: number, range: DateRange, stateId: number | null, day = istDate()) {
  const all = [...byUser.values()].flat();
  if (new Set(all).size !== all.length) throw new AssignError("The same lead is in two lists. Nothing was assigned: preview again.");
  // Given for a later day: stamped with that day's start, so they join her list on that day, not before.
  const now = day > istDate() ? istDayStart(day) : new Date();
  const given = new Map<number, number>();
  for (const [userId, leadIds] of byUser) {
    if (!leadIds.length) continue;
    const done = await tx
      .update(leads)
      .set({ ownerId: userId, assignedAt: now })
      .where(and(inArray(leads.id, leadIds), poolWhere(range, stateId)))
      .returning({ id: leads.id });
    if (done.length !== leadIds.length)
      throw new AssignError(
        `${leadIds.length - done.length} of these leads were assigned or changed since the list was made. Nothing was assigned: preview again.`,
      );
    given.set(userId, done.length);
    await tx
      .insert(leadEvents)
      .values(done.map((d) => ({ leadId: d.id, userId: actorId, type: "assigned" as const, newValue: String(userId) })));
  }
  return given;
}

/** Assigns a plan in full, or throws AssignError and assigns nothing. */
export async function assignLeads(plan: PlanItem[], range: DateRange, actorId: number, clearUsers: number[] = []) {
  const sid = await currentStateId();
  return db.transaction(async (tx) => {
    const p = await pick(tx, plan, range, true, sid, clearUsers);
    await clearToday(tx, clearUsers, actorId);
    return { given: await give(tx, p.byUser, actorId, range, sid), own: p.own };
  });
}

/** Assigns exactly the leads the manager saw in the preview, or throws AssignError and assigns nothing. */
export async function assignExact(
  lists: { userId: number; leadIds: number[] }[],
  range: DateRange,
  actorId: number,
  clearUsers: number[] = [],
  day = istDate(),
) {
  const sid = await currentStateId();
  return db.transaction(async (tx) => {
    const ids = lists.flatMap((l) => l.leadIds);
    // Lock the rows first, so a second manager waits instead of racing.
    if (ids.length) await tx.execute(sql`select id from leads where id = any(${intArray(ids)}) for update`);
    // "Clear today's leads, then assign": those people first give back today's uncalled leads.
    await clearToday(tx, clearUsers, actorId, day);
    return give(tx, new Map(lists.map((l) => [l.userId, l.leadIds])), actorId, range, sid, day);
  });
}

export type PreviewLead = {
  id: number;
  name: string | null;
  mobile: string | null;
  district: string | null;
  leadDate: string | null;
  source: string | null;
};

/** The leads a plan would give each person, without assigning anything. */
export async function previewLeads(plan: PlanItem[], range: DateRange, clearUsers: number[] = [], day = istDate()) {
  const sid = await currentStateId();
  const { byUser, own } = await db.transaction(async (tx) => pick(tx, plan, range, false, sid, clearUsers, day));
  const ids = [...byUser.values()].flat();
  const rows = ids.length
    ? await db
        .select({
          id: leads.id,
          name: sql<string | null>`coalesce(${leads.consumerName}, ${leads.firstName})`,
          mobile: leads.mobile,
          district: districts.name,
          leadDate: leads.leadDate,
          source: sourceText,
        })
        .from(leads)
        .leftJoin(districts, eq(districts.id, leads.districtId))
        .where(inArray(leads.id, ids))
    : [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  return [...byUser].map(([userId, list]) => ({
    userId,
    own: own.get(userId) ?? 0,
    leads: list.map((id) => byId.get(id)).filter((x): x is PreviewLead => !!x),
  }));
}

/** Who was given which lead on a day (from the history, so later moves don't hide it), newest first, one page at a time. */
export async function assignedOn(day: string, userId: number | null, page = 1, perPage = 200) {
  const owner = alias(users, "owner");
  const actor = alias(users, "actor");
  const toId = sql`(case when ${leadEvents.newValue} ~ '^[0-9]+$' then ${leadEvents.newValue}::int end)`;
  const where = and(
    eq(leadEvents.type, "assigned"),
    gte(leadEvents.at, istDayStart(day)),
    lt(leadEvents.at, istDayEnd(day)),
    userId ? eq(owner.id, userId) : undefined,
  );
  const [rows, perPerson] = await Promise.all([
    db
      .select({
        leadId: leadEvents.leadId,
        at: leadEvents.at,
        toId: owner.id,
        to: owner.name,
        by: actor.name,
        name: sql<string | null>`coalesce(${leads.consumerName}, ${leads.firstName})`,
        mobile: leads.mobile,
        district: districts.name,
        leadDate: leads.leadDate,
        source: sourceText,
        status: leads.status,
        nowWithId: leads.ownerId,
      })
      .from(leadEvents)
      .innerJoin(leads, eq(leads.id, leadEvents.leadId))
      .innerJoin(owner, sql`${owner.id} = ${toId}`)
      .leftJoin(actor, eq(actor.id, leadEvents.userId))
      .leftJoin(districts, eq(districts.id, leads.districtId))
      .where(where)
      .orderBy(desc(leadEvents.at), asc(owner.name), asc(leadEvents.leadId))
      .limit(perPage)
      .offset((page - 1) * perPage),
    db
      .select({ id: owner.id, name: owner.name, n: sql<number>`count(*)`.mapWith(Number) })
      .from(leadEvents)
      .innerJoin(owner, sql`${owner.id} = ${toId}`)
      .where(where)
      .groupBy(owner.id, owner.name)
      .orderBy(asc(owner.name)),
  ]);
  return { rows, perPerson, total: perPerson.reduce((s, p) => s + p.n, 0) };
}

export async function setLeave(userId: number, day: string, onLeave: boolean) {
  const [u] = await db.select({ target: users.dailyTarget }).from(users).where(eq(users.id, userId));
  if (!u) return;
  await db
    .insert(dailyStats)
    .values({ userId, date: day, target: u.target, onLeave })
    .onConflictDoUpdate({ target: [dailyStats.userId, dailyStats.date], set: { onLeave } });
}

/** Assign today → Lead source: the source she is given first (null = none). */
export async function setPreferredSource(userId: number, source: PreferredSource | null) {
  await db
    .update(users)
    .set({ preferredSource: source })
    .where(and(eq(users.id, userId), eq(users.role, "telecaller")));
}

/** The switch on Assign today: new leads (false) or old leads (true). Leads she already has stay with her. */
export async function setOldCalls(userId: number, oldCalls: boolean) {
  await db
    .update(users)
    .set({ oldCalls })
    .where(and(eq(users.id, userId), eq(users.role, "telecaller")));
}

export async function setTarget(userId: number, target: number) {
  await db
    .update(users)
    .set({ dailyTarget: target })
    .where(and(eq(users.id, userId), eq(users.role, "telecaller")));
}

/** ↩ Sends a telecaller's never-called new leads from earlier days back to Unassigned. Callbacks stay with her. */
export async function takeBack(userId: number, day: string, actorId: number) {
  const back = await db
    .update(leads)
    .set({ ownerId: null, assignedAt: null })
    .where(
      and(
        eq(leads.ownerId, userId),
        eq(leads.status, "New"),
        eq(leads.attempts, 0),
        lt(leads.assignedAt, istDayStart(day)),
        await inState(),
      ),
    )
    .returning({ id: leads.id });
  if (back.length)
    await db.insert(leadEvents).values(
      back.map((b) => ({
        leadId: b.id,
        userId: actorId,
        type: "assigned" as const,
        oldValue: String(userId),
        newValue: "Unassigned (taken back)",
      })),
    );
  return back.length;
}

/** ⇄ Splits an absent telecaller's callbacks (due today or overdue) evenly among the others who are present. */
export async function shareCallbacks(userId: number, day: string, actorId: number) {
  const { rows } = await getPlan(day);
  const others = rows.filter((r) => r.id !== userId && !r.onLeave).sort((a, b) => a.alreadyInList - b.alreadyInList);
  if (!others.length) return 0;

  const due = await db
    .select({ id: leads.id })
    .from(leads)
    .where(
      and(
        eq(leads.ownerId, userId),
        inArray(leads.status, [...CALLBACK_STATUSES]),
        lt(leads.nextCallAt, istDayEnd(day)),
        await inState(),
      ),
    )
    .orderBy(asc(leads.nextCallAt));

  return db.transaction(async (tx) => {
    let moved = 0;
    for (let k = 0; k < others.length; k++) {
      const part = due.filter((_, i) => i % others.length === k).map((d) => d.id);
      if (!part.length) continue;
      const done = await tx
        .update(leads)
        .set({ ownerId: others[k].id, assignedAt: new Date() })
        .where(and(inArray(leads.id, part), eq(leads.ownerId, userId)))
        .returning({ id: leads.id });
      moved += done.length;
      if (done.length)
        await tx.insert(leadEvents).values(
          done.map((d) => ({
            leadId: d.id,
            userId: actorId,
            type: "assigned" as const,
            oldValue: String(userId),
            newValue: String(others[k].id),
          })),
        );
    }
    return moved;
  });
}

/**
 * One row per telecaller: her latest page report today (on a lead = leadId, active between calls = leadId null,
 * none today = seenAt null) and when she last saved a call in the app (any day).
 */
export type NowCalling = {
  userId: number;
  leadId: number | null;
  name: string | null;
  since: string | null;
  seenAt: string | null;
  lastCallAt: string | null;
};

export async function nowCalling(day: string): Promise<NowCalling[]> {
  const r = await db
    .select({
      userId: users.id,
      leadId: callerPresence.leadId,
      name: sql<string | null>`coalesce(${leads.consumerName}, ${leads.firstName})`,
      since: callerPresence.since,
      seenAt: callerPresence.seenAt,
      lastCallAt: sql<string | null>`(select max(c.called_at) from calls c where c.user_id = ${users.id})`,
    })
    .from(users)
    .leftJoin(callerPresence, and(eq(callerPresence.userId, users.id), gte(callerPresence.seenAt, istDayStart(day))))
    .leftJoin(leads, eq(leads.id, callerPresence.leadId))
    .where(eq(users.role, "telecaller"));
  const iso = (d: Date | string | null) => (d ? new Date(d).toISOString() : null);
  return r.map((x) => ({ ...x, since: iso(x.since), seenAt: iso(x.seenAt), lastCallAt: iso(x.lastCallAt) }));
}

/** Every district with its unassigned and total leads, and who covers it, for the Telecaller districts page. */
export async function districtCover() {
  // Each district carries its state: the page groups them by it (two states can share a district name: Aurangabad).
  const one = await currentStateId();
  const [list, links, tcs] = await Promise.all([
    db
      .select({
        id: districts.id,
        name: districts.name,
        stateId: states.id,
        state: states.name,
        unassigned: sql<number>`count(${leads.id}) filter (where ${leads.ownerId} is null and ${leads.status} = 'New' and ${leads.mobile} is not null and ${leads.repeatOf} is null)`.mapWith(Number),
        total: sql<number>`count(${leads.id})`.mapWith(Number),
      })
      .from(districts)
      .innerJoin(states, eq(states.id, districts.stateId))
      .leftJoin(leads, eq(leads.districtId, districts.id))
      .where(one ? eq(districts.stateId, one) : eq(states.isActive, true))
      .groupBy(districts.id, districts.name, states.id, states.name)
      .orderBy(asc(states.id), asc(districts.name)),
    db.select().from(telecallerDistricts).where(inArray(telecallerDistricts.districtId, db.select({ id: districts.id }).from(districts).where(await inState(districts.stateId)))),
    db
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(and(eq(users.role, "telecaller"), eq(users.isActive, true)))
      .orderBy(asc(users.name)),
  ]);
  return { districts: list, links, telecallers: tcs };
}

/** Replaces who covers which district, for the districts on the page (the chosen state); other states' links stay. */
export async function saveDistrictCover(links: { userId: number; districtId: number }[]) {
  const { telecallers, districts: ds } = await districtCover();
  const okUser = new Set(telecallers.map((t) => t.id));
  const okDistrict = new Set(ds.map((d) => d.id));
  const rows = links.filter((l) => okUser.has(l.userId) && okDistrict.has(l.districtId));
  await db.transaction(async (tx) => {
    if (okUser.size && okDistrict.size)
      await tx
        .delete(telecallerDistricts)
        .where(and(inArray(telecallerDistricts.userId, [...okUser]), inArray(telecallerDistricts.districtId, [...okDistrict])));
    if (rows.length) await tx.insert(telecallerDistricts).values(rows).onConflictDoNothing();
  });
  return rows.length;
}
