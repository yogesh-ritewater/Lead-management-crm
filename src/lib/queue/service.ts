// The telecaller's daily queue (spec v2 §4.3): today's calls in order, plus today's outcome tabs.
import "server-only";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { appointments, calls, dailyStats, db, districts, leads, users } from "@/db";
import { addWorkDays, istDayEnd, istDayStart } from "@/lib/day";

export type QueueLead = {
  id: number;
  name: string | null;
  mobile: string | null;
  district: string | null;
  source: string | null;
  bill: string | null;
  status: string;
  lastOutcome: string | null;
  lastCalledAt: Date | null;
  nextCallAt: Date | null;
  assignedAt: Date | null;
  attempts: number;
  doneOn: string | null;
  apptSlot?: string | null;
};

/** Outcome tabs: today's leads grouped by what the customer said (spec v2 §4.3). */
export const OUTCOME_TABS = [
  { key: "switched", label: "Switched off", outcomes: ["Switched off"] },
  { key: "again", label: "Call again", outcomes: ["No answer", "Busy", "Call back later", "Rescheduled", "Cancelled"] },
  { key: "appt", label: "Appointment & interested", outcomes: ["Appointment booked", "Confirmed", "Interested"] },
  {
    key: "lost",
    label: "Lost / not leads",
    outcomes: ["Not interested", "Already installed", "Not eligible", "Wrong number"],
  },
] as const;

const cols = {
  id: leads.id,
  name: sql<string | null>`coalesce(${leads.consumerName}, ${leads.firstName})`,
  mobile: leads.mobile,
  district: districts.name,
  source: leads.leadSource,
  bill: leads.billAmount,
  status: leads.status,
  lastOutcome: leads.lastOutcome,
  lastCalledAt: leads.lastCalledAt,
  nextCallAt: leads.nextCallAt,
  assignedAt: leads.assignedAt,
  attempts: leads.attempts,
  doneOn: leads.doneOn,
};

export async function getQueue(userId: number, day: string) {
  const start = istDayStart(day);
  const end = istDayEnd(day);
  const tomorrow = addWorkDays(day, 1);
  // A lead without a number, or a repeated sheet row, waits on the Dashboard's "Sheet leads to sort out".
  const mine = and(eq(leads.ownerId, userId), isNotNull(leads.mobile), isNull(leads.repeatOf));
  const callback = inArray(leads.status, ["In progress", "Callback scheduled"]);
  const notTouchedToday = or(sql`${leads.lastCalledAt} is null`, lt(leads.lastCalledAt, start));

  const base = () => db.select(cols).from(leads).leftJoin(districts, eq(districts.id, leads.districtId));

  const [overdue, dueToday, confirm, fresh, touched, me, appMade, sheetMade] = await Promise.all([
    base()
      .where(and(mine, callback, lt(leads.nextCallAt, start), notTouchedToday))
      .orderBy(asc(leads.nextCallAt)),
    base()
      .where(and(mine, callback, gte(leads.nextCallAt, start), lt(leads.nextCallAt, end), notTouchedToday))
      .orderBy(asc(leads.nextCallAt)),
    db
      .select({ ...cols, apptSlot: appointments.timeSlot })
      .from(appointments)
      .innerJoin(leads, eq(leads.id, appointments.leadId))
      .leftJoin(districts, eq(districts.id, leads.districtId))
      .where(and(mine, eq(appointments.apptDate, tomorrow), inArray(appointments.status, ["booked", "rescheduled", "exported"]), isNull(appointments.confirmedAt), notTouchedToday)),
    // New leads: left from earlier days first, then today's; newest lead date first within each.
    base()
      .where(and(mine, eq(leads.status, "New")))
      .orderBy(sql`${leads.assignedAt} >= ${start}`, desc(leads.leadDate), desc(leads.id)),
    // Everything she called today (for the outcome tabs and Marked as done).
    base()
      .where(and(mine, gte(leads.lastCalledAt, start), lt(leads.lastCalledAt, end)))
      .orderBy(desc(leads.lastCalledAt)),
    db
      .select({ name: users.name, target: users.dailyTarget, dayTarget: dailyStats.target, reason: dailyStats.shortfallReason })
      .from(users)
      .leftJoin(dailyStats, and(eq(dailyStats.userId, users.id), eq(dailyStats.date, day)))
      .where(eq(users.id, userId)),
    db.$count(calls, and(eq(calls.userId, userId), gte(calls.calledAt, start), lt(calls.calledAt, end))),
    // Calls recorded in the Google Sheet for this day count too (one per lead), as on the dashboard.
    db.$count(leads, and(eq(leads.sheetCallerId, userId), eq(leads.sheetCalledOn, day))),
  ]);

  const done = touched.filter((l) => l.doneOn === day);
  const savedNotDone = touched.filter((l) => l.doneOn !== day);
  const tabs = OUTCOME_TABS.map((t) => ({
    ...t,
    leads: touched.filter(
      (l) =>
        (t.outcomes as readonly string[]).includes(l.lastOutcome ?? "") ||
        (t.key === "lost" && l.status === "Unreachable"),
    ),
  }));

  const target = me[0]?.dayTarget ?? me[0]?.target ?? 150;
  const left = fresh.filter((l) => l.assignedAt && l.assignedAt < start).length;
  const callbacks = overdue.length + dueToday.length + confirm.length;

  return {
    target,
    callsMade: appMade + sheetMade,
    shortfallReason: me[0]?.reason ?? null,
    sections: { savedNotDone, overdue, dueToday, confirm, fresh },
    counts: { callbacks, left, newToday: fresh.length - left },
    todaysCalls: savedNotDone.length + callbacks + fresh.length,
    tabs,
    done,
    dayStart: start,
  };
}

/** The telecaller's reason for ending the day short of target (shown on the dashboard, spec 4.7). */
export async function setShortfallReason(userId: number, day: string, reason: string | null) {
  const [u] = await db.select({ target: users.dailyTarget }).from(users).where(eq(users.id, userId));
  await db
    .insert(dailyStats)
    .values({ userId, date: day, target: u?.target ?? 150, shortfallReason: reason })
    .onConflictDoUpdate({ target: [dailyStats.userId, dailyStats.date], set: { shortfallReason: reason } });
}
