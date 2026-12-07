// Daily assignment (spec v2 §4.2 and §4.8): the "Assign today" numbers, the assignment itself,
// leave, take-back and sharing callbacks. All reads and writes for one IST day.
import "server-only";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, lte, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { appointments, callerPresence, dailyStats, db, districts, leadEvents, leads, users } from "@/db";
import { addWorkDays, istDayEnd, istDayStart } from "@/lib/day";
import type { Availability, DateRange } from "./rules";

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
  newToday: number; // new leads given today, not called yet
  alreadyInList: number;
  callsMade: number;
  room: number; // target − calls made − already in list
  toGive: number; // suggested: room, or 0 on leave
};

export async function getPlan(day: string): Promise<{ rows: PlanRow[]; unassigned: number }> {
  const start = istDayStart(day);
  const end = istDayEnd(day);
  const prev = addWorkDays(day, -1);
  const tomorrow = addWorkDays(day, 1);

  const tcs = await db
    .select({ id: users.id, name: users.name, target: users.dailyTarget })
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
      today: sql<number>`count(*) filter (where ${leads.status} = 'New' and ${leads.assignedAt} >= ${start})`.mapWith(
        Number,
      ),
    })
    .from(leads)
    .where(inArray(leads.ownerId, ids))
    .groupBy(leads.ownerId);

  const confirmCounts = await db
    .select({ owner: leads.ownerId, n: sql<number>`count(*)`.mapWith(Number) })
    .from(appointments)
    .innerJoin(leads, eq(leads.id, appointments.leadId))
    .where(and(inArray(leads.ownerId, ids), eq(appointments.apptDate, tomorrow), inArray(appointments.status, ["booked", "rescheduled", "exported"]), isNull(appointments.confirmedAt)))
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
        from leads where sheet_called_on >= ${prev}::date and sheet_caller_id is not null
      ) c
      where c.user_id = any(${`{${ids.join(",")}}`}::int[])
      group by c.user_id`)
  ).rows.map((r) => ({ user: Number(r.user), today: Number(r.today), prev: Number(r.prev) }));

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
    const room = Math.max(0, t.target - callsMade - alreadyInList);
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
      alreadyInList,
      callsMade,
      room,
      toGive: onLeave ? 0 : room,
    };
  });
  return { rows, unassigned: await countUnassigned() };
}

export async function countUnassigned() {
  // Leads without a valid number wait under Unassigned → Needs a number until someone fixes it.
  return db.$count(leads, and(isNull(leads.ownerId), eq(leads.status, "New"), isNotNull(leads.mobile), isNull(leads.repeatOf)));
}

/** Unassigned, callable leads whose lead date falls in the range. Leads with no lead date only count when there is no range. */
function poolWhere(range: DateRange, districtId?: number | null): SQL {
  return and(
    isNull(leads.ownerId),
    eq(leads.status, "New"),
    isNotNull(leads.mobile),
    isNull(leads.repeatOf),
    range.from ? gte(leads.leadDate, range.from) : undefined,
    range.to ? lte(leads.leadDate, range.to) : undefined,
    districtId ? eq(leads.districtId, districtId) : undefined,
  )!;
}

/** Unassigned leads in the range: in all, per district, and how many have no lead date (left out by a range). */
export async function availability(range: DateRange): Promise<Availability & { noDate: number }> {
  const hasRange = !!(range.from || range.to);
  const [total, perDistrict, noDate] = await Promise.all([
    db.$count(leads, poolWhere(range)),
    db
      .select({ id: districts.id, name: districts.name, n: sql<number>`count(*)`.mapWith(Number) })
      .from(leads)
      .innerJoin(districts, eq(districts.id, leads.districtId))
      .where(poolWhere(range))
      .groupBy(districts.id, districts.name)
      .orderBy(asc(districts.name)),
    hasRange ? db.$count(leads, and(poolWhere({ from: null, to: null }), isNull(leads.leadDate))) : Promise.resolve(0),
  ]);
  return { total, districts: perDistrict, noDate };
}

export class AssignError extends Error {}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type PlanItem = { userId: number; count: number; districtId: number | null };

const intArray = (ids: number[]) => sql`${`{${ids.join(",")}}`}::int[]`;

/**
 * Picks the leads for a plan, newest lead date first. A person with a district gets leads from that district only;
 * everyone else is dealt one at a time in turn from what is left, so they get a fair mix.
 * With lock = true the rows are locked (SKIP LOCKED) so two managers never pick the same lead.
 * Throws AssignError when the plan cannot be filled in full: nothing is given out half-way.
 */
async function pick(tx: Tx, plan: PlanItem[], range: DateRange, lock: boolean) {
  const take = async (limit: number, districtId: number | null, skip: number[]) =>
    limit <= 0
      ? []
      : (
          await tx.execute<{ id: number }>(sql`
            select id from leads
            where owner_id is null and status = 'New' and mobile is not null and repeat_of is null
              ${range.from ? sql`and lead_date >= ${range.from}` : sql``}
              ${range.to ? sql`and lead_date <= ${range.to}` : sql``}
              ${districtId ? sql`and district_id = ${districtId}` : sql``}
              ${skip.length ? sql`and id <> all(${intArray(skip)})` : sql``}
            order by lead_date desc nulls last, id desc
            limit ${limit}
            ${lock ? sql`for update skip locked` : sql``}`)
        ).rows.map((r) => Number(r.id));

  const short = (have: number, want: number) =>
    new AssignError(
      lock
        ? `Only ${have} of the ${want} leads could be reserved. Someone else may be assigning right now, or leads changed. Nothing was assigned; the numbers are refreshed, check them and try again.`
        : `Only ${have} of the ${want} leads are available now. The numbers are refreshed.`,
    );

  const byUser = new Map<number, number[]>();
  const taken: number[] = [];
  // District picks first, so the mixed deal doesn't use up a district someone asked for.
  for (const p of plan.filter((p) => p.districtId && p.count > 0)) {
    const got = await take(p.count, p.districtId, taken);
    if (got.length < p.count) throw short(got.length, p.count);
    byUser.set(p.userId, got);
    taken.push(...got);
  }
  const mixed = plan.filter((p) => !p.districtId && p.count > 0);
  const want = mixed.reduce((s, p) => s + p.count, 0);
  const ids = await take(want, null, taken);
  if (ids.length < want) throw short(ids.length, want);

  // Deal in turn: round 1 gives one to each person, round 2 the next, …
  const left = new Map(mixed.map((p) => [p.userId, p.count]));
  for (let i = 0; i < ids.length;) {
    for (const p of mixed) {
      if (i >= ids.length) break;
      if ((left.get(p.userId) ?? 0) > 0) {
        byUser.set(p.userId, [...(byUser.get(p.userId) ?? []), ids[i++]]);
        left.set(p.userId, left.get(p.userId)! - 1);
      }
    }
  }
  return byUser;
}

/** Writes owners for exact lead ids. Every lead must still be unassigned, callable and in the range, or nothing is written. */
async function give(tx: Tx, byUser: Map<number, number[]>, actorId: number, range: DateRange) {
  const all = [...byUser.values()].flat();
  if (new Set(all).size !== all.length) throw new AssignError("The same lead is in two lists. Nothing was assigned: preview again.");
  const now = new Date();
  const given = new Map<number, number>();
  for (const [userId, leadIds] of byUser) {
    if (!leadIds.length) continue;
    const done = await tx
      .update(leads)
      .set({ ownerId: userId, assignedAt: now })
      .where(and(inArray(leads.id, leadIds), poolWhere(range)))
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
export async function assignLeads(plan: PlanItem[], range: DateRange, actorId: number) {
  return db.transaction(async (tx) => give(tx, await pick(tx, plan, range, true), actorId, range));
}

/** Assigns exactly the leads the manager saw in the preview, or throws AssignError and assigns nothing. */
export async function assignExact(lists: { userId: number; leadIds: number[] }[], range: DateRange, actorId: number) {
  return db.transaction(async (tx) => {
    const ids = lists.flatMap((l) => l.leadIds);
    // Lock the rows first, so a second manager waits instead of racing.
    if (ids.length) await tx.execute(sql`select id from leads where id = any(${intArray(ids)}) for update`);
    return give(tx, new Map(lists.map((l) => [l.userId, l.leadIds])), actorId, range);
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
export async function previewLeads(plan: PlanItem[], range: DateRange) {
  const byUser = await db.transaction(async (tx) => pick(tx, plan, range, false));
  const ids = [...byUser.values()].flat();
  const rows = ids.length
    ? await db
        .select({
          id: leads.id,
          name: sql<string | null>`coalesce(${leads.consumerName}, ${leads.firstName})`,
          mobile: leads.mobile,
          district: districts.name,
          leadDate: leads.leadDate,
          source: leads.leadSource,
        })
        .from(leads)
        .leftJoin(districts, eq(districts.id, leads.districtId))
        .where(inArray(leads.id, ids))
    : [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  return [...byUser].map(([userId, list]) => ({
    userId,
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
        source: leads.leadSource,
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

export type NowCalling = { userId: number; leadId: number; name: string | null; since: string; seenAt: string };

/** The lead each telecaller has open (or last had open today), from her lead page's reports. */
export async function nowCalling(day: string): Promise<NowCalling[]> {
  const r = await db
    .select({
      userId: callerPresence.userId,
      leadId: callerPresence.leadId,
      name: sql<string | null>`coalesce(${leads.consumerName}, ${leads.firstName})`,
      since: callerPresence.since,
      seenAt: callerPresence.seenAt,
    })
    .from(callerPresence)
    .innerJoin(leads, eq(leads.id, callerPresence.leadId))
    .where(gte(callerPresence.seenAt, istDayStart(day)));
  return r.map((x) => ({ ...x, leadId: x.leadId!, since: x.since.toISOString(), seenAt: x.seenAt.toISOString() }));
}
