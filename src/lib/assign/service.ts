// Daily assignment (spec v2 §4.2 and §4.8): the "Assign today" numbers, the assignment itself,
// leave, take-back and sharing callbacks. All reads and writes for one IST day.
import "server-only";
import { and, asc, eq, gte, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { appointments, calls, dailyStats, db, districts, leadEvents, leads, users } from "@/db";
import { addWorkDays, istDayEnd, istDayStart } from "@/lib/day";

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

  const callCounts = await db
    .select({
      user: calls.userId,
      today: sql<number>`count(*) filter (where ${calls.calledAt} >= ${start} and ${calls.calledAt} < ${end})`.mapWith(
        Number,
      ),
      prev: sql<number>`count(*) filter (where ${calls.calledAt} >= ${istDayStart(prev)} and ${calls.calledAt} < ${istDayEnd(prev)})`.mapWith(
        Number,
      ),
    })
    .from(calls)
    .where(and(inArray(calls.userId, ids), gte(calls.calledAt, istDayStart(prev))))
    .groupBy(calls.userId);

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
      yesterday: { day: prev, made: before?.callsMade ?? c?.prev ?? 0, target: before?.target ?? t.target },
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

/** Unassigned leads waiting in each district, for the district choice on Assign today. */
export async function unassignedByDistrict() {
  return db
    .select({ id: districts.id, name: districts.name, n: sql<number>`count(*)`.mapWith(Number) })
    .from(leads)
    .innerJoin(districts, eq(districts.id, leads.districtId))
    .where(and(isNull(leads.ownerId), eq(leads.status, "New"), isNotNull(leads.mobile), isNull(leads.repeatOf)))
    .groupBy(districts.id, districts.name)
    .orderBy(asc(districts.name));
}

/**
 * Gives out unassigned leads, newest first. A person with a district gets leads from that district only;
 * everyone else is dealt one at a time in turn from all districts, so they get a fair mix.
 * Safe when two people assign at once: rows are locked with SKIP LOCKED and only updated while still unassigned.
 */
export async function assignLeads(plan: { userId: number; count: number; districtId?: number | null }[], actorId: number) {
  const wanted = plan.filter((p) => p.count > 0);
  const total = wanted.reduce((s, p) => s + p.count, 0);
  if (!total) return { given: new Map<number, number>(), short: 0 };

  return db.transaction(async (tx) => {
    const take = async (limit: number, districtId: number | null, skip: number[]) =>
      (
        await tx.execute<{ id: number }>(sql`
          select id from leads
          where owner_id is null and status = 'New' and mobile is not null and repeat_of is null
            ${districtId ? sql`and district_id = ${districtId}` : sql``}
            ${skip.length ? sql`and id not in (${sql.join(skip.map((x) => sql`${x}`), sql`, `)})` : sql``}
          order by lead_date desc nulls last, id desc
          limit ${limit}
          for update skip locked`)
      ).rows.map((r) => r.id);

    const byUser = new Map<number, number[]>();
    const taken: number[] = [];
    // District picks first, so the mixed deal doesn't use up a district someone asked for.
    for (const p of wanted.filter((p) => p.districtId)) {
      const got = await take(p.count, p.districtId!, taken);
      byUser.set(p.userId, got);
      taken.push(...got);
    }
    const mixed = wanted.filter((p) => !p.districtId);
    const ids = await take(mixed.reduce((s, p) => s + p.count, 0) || 0, null, taken);

    // Deal in turn: round 1 gives one to each person, round 2 the next, …
    const left = new Map(mixed.map((p) => [p.userId, p.count]));
    for (let i = 0; i < ids.length;) {
      let dealt = false;
      for (const p of mixed) {
        if (i >= ids.length) break;
        if ((left.get(p.userId) ?? 0) > 0) {
          byUser.set(p.userId, [...(byUser.get(p.userId) ?? []), ids[i++]]);
          left.set(p.userId, left.get(p.userId)! - 1);
          dealt = true;
        }
      }
      if (!dealt) break;
    }

    const now = new Date();
    const given = new Map<number, number>();
    for (const [userId, leadIds] of byUser) {
      const done = await tx
        .update(leads)
        .set({ ownerId: userId, assignedAt: now })
        .where(and(inArray(leads.id, leadIds), isNull(leads.ownerId)))
        .returning({ id: leads.id });
      given.set(userId, done.length);
      if (done.length)
        await tx
          .insert(leadEvents)
          .values(
            done.map((d) => ({ leadId: d.id, userId: actorId, type: "assigned" as const, newValue: String(userId) })),
          );
    }
    const assigned = [...given.values()].reduce((s, n) => s + n, 0);
    return { given, short: total - assigned };
  });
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
