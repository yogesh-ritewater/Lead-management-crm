// The telecaller's daily queue (spec v2 §4.3): today's calls in order, plus today's outcome tabs.
import { inState } from "@/lib/state";
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, lte, or, sql } from "drizzle-orm";
import { sourceText } from "@/lib/lead-source";
import { appointments, calls, dailyStats, db, districts, leads, users } from "@/db";
import { addWorkDays, istDayEnd, istDayStart } from "@/lib/day";
import { ownSheetCall } from "@/lib/calls/sheet";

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
  stage: string | null;
  remarks: string | null;
  bucket: string;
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

/** Latest remark: from her last call in the app, else the "Telecaller Remarks" copied from the Google Sheet. */
const REMARKS = sql<string | null>`coalesce(
    (select c.remarks from calls c where c.lead_id = "leads"."id" and nullif(trim(c.remarks), '') is not null order by c.called_at desc limit 1),
    (select substring(e.new_value from 'remarks: "(.*?)"(?: · (?:field expert |lead date "|units "|bill "|follow-up ")|$)')
       from lead_events e where e.lead_id = "leads"."id" and e.new_value like 'From the Google Sheet:%' order by e.at desc limit 1))`;

/**
 * Which outcome tab a lead belongs to: switched, again, appt, lost (or new = never called).
 * A lead closed as Unreachable after 3 unanswered calls in a row stays under what its last call was: Switched off,
 * or Call again for No answer / Busy. Lost holds only the real "not leads" (not interested, installed, not eligible…).
 * An outcome saved in the app decides first. Leads called in the Google Sheet have none, so the sheet's stage
 * decides (Lost / Already Installed / Appointment Fixed), and for "Assigned" or a blank stage the remark does:
 * "Switch off" → Switched off; "Wrong no", "Invalid", "Out of service", "Not required" → Lost; anything else
 * ("Not answer", "Busy", "Call back") → Call again. Used by My queue and All my leads alike.
 */
const BUCKET = sql<string>`case
  when ${leads.status} = 'Unreachable' and ${leads.lastOutcome} = 'Switched off' then 'switched'
  when ${leads.status} = 'Unreachable' and ${leads.lastOutcome} in ('No answer', 'Busy') then 'again'
  when ${leads.status} in ('Not interested', 'Already installed', 'Not eligible', 'Unreachable', 'Wrong number', 'Duplicate')
    or ${leads.lastOutcome} in ('Not interested', 'Already installed', 'Not eligible', 'Wrong number') then 'lost'
  when ${leads.status} in ('Appointment booked', 'Exported to SolarOps')
    or ${leads.lastOutcome} in ('Appointment booked', 'Confirmed', 'Interested') then 'appt'
  when ${leads.lastOutcome} = 'Switched off' then 'switched'
  when ${leads.lastOutcome} is not null then 'again'
  when ${leads.lastCalledAt} is null and ${leads.status} = 'New' then 'new'
  when coalesce(${REMARKS}, '') ~* '(switc|swich|swtich|swith off)' then 'switched'
  when coalesce(${REMARKS}, '') ~* '(out[[:space:]]*of[[:space:]]*(service|network|coverage|range)|wrong|invalid|not[[:space:]]*(required|interested|intrested|eligible)|no[[:space:]]*need)' then 'lost'
  else 'again' end`;

const cols = {
  id: leads.id,
  name: sql<string | null>`coalesce(${leads.consumerName}, ${leads.firstName})`,
  mobile: leads.mobile,
  district: districts.name,
  source: sourceText,
  bill: leads.billAmount,
  status: leads.status,
  lastOutcome: leads.lastOutcome,
  lastCalledAt: leads.lastCalledAt,
  nextCallAt: leads.nextCallAt,
  assignedAt: leads.assignedAt,
  attempts: leads.attempts,
  doneOn: leads.doneOn,
  // Pipeline stage as written in the Google Sheet.
  stage: leads.sheetStage,
  // Latest remark: from her last call in the app, else the "Telecaller Remarks" copied from the sheet.
  remarks: REMARKS,
  // Which outcome tab the lead belongs to (see BUCKET).
  bucket: BUCKET,
};

export async function getQueue(userId: number, day: string) {
  const start = istDayStart(day);
  const end = istDayEnd(day);
  const tomorrow = addWorkDays(day, 1); // the next working day; on Saturday the visits to confirm are Sunday's and Monday's
  // A lead without a number, or a repeated sheet row, waits on the Dashboard's "Sheet leads to sort out".
  // Her leads in the chosen state. The day's call count and target stay across all states: they are hers.
  const st = await inState();
  const mine = and(eq(leads.ownerId, userId), isNotNull(leads.mobile), isNull(leads.repeatOf), st);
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
      .where(and(mine, gt(appointments.apptDate, day), lte(appointments.apptDate, tomorrow), inArray(appointments.status, ["booked", "rescheduled", "exported"]), isNull(appointments.confirmedAt), notTouchedToday)),
    // New assigned leads: given to her today and not called yet (in the app or the sheet), newest lead date first.
    // Called ones are in "Today's made calls"; older never-called leads stay in All my leads.
    base()
      .where(
        and(
          mine,
          eq(leads.status, "New"),
          gte(leads.assignedAt, start),
          lt(leads.assignedAt, end), // leads already given for tomorrow show tomorrow
          eq(leads.attempts, 0),
          isNull(leads.lastCalledAt),
          isNull(leads.sheetCalledOn),
        ),
      )
      .orderBy(desc(leads.leadDate), desc(leads.id)),
    // Everything she called today (for the outcome tabs and Marked as done), no-number leads too: the same leads
    // "Called today" counts (her app calls today, plus sheet calls written under her name for today), so the
    // two numbers always agree. A repeated sheet row holding the same call as its first row is left out.
    base()
      .where(
        and(
          or(
            sql`exists (select 1 from calls c where c.lead_id = "leads"."id" and c.user_id = ${userId} and c.called_at >= ${start} and c.called_at < ${end})`,
            and(eq(leads.sheetCallerId, userId), eq(leads.sheetCalledOn, day), ownSheetCall("leads")),
          ),
          st,
        ),
      )
      .orderBy(sql`${leads.lastCalledAt} desc nulls last`, desc(leads.id)),
    db
      .select({ name: users.name, target: users.dailyTarget, dayTarget: dailyStats.target, reason: dailyStats.shortfallReason })
      .from(users)
      .leftJoin(dailyStats, and(eq(dailyStats.userId, users.id), eq(dailyStats.date, day)))
      .where(eq(users.id, userId)),
    db.$count(calls, and(eq(calls.userId, userId), gte(calls.calledAt, start), lt(calls.calledAt, end))),
    // Calls recorded in the Google Sheet for this day count too (one per lead), as on the dashboard.
    db.$count(leads, and(eq(leads.sheetCallerId, userId), eq(leads.sheetCalledOn, day), ownSheetCall("leads"))),
  ]);

  // Marked as done = every lead she called today, whatever the outcome.
  const done = touched;
  const savedNotDone = touched.filter((l) => l.doneOn !== day);
  const tabs = OUTCOME_TABS.map((t) => ({ ...t, leads: touched.filter((l) => l.bucket === t.key) }));

  // Leads she called today, each counted once however many times she rang it: any lead at all —
  // new or old, assigned to her or not — from calls logged in the app plus Google Sheet calls for the day.
  // (callsMade, by contrast, counts every call, so a lead rung twice counts twice there.)
  const calledRows = await db.execute(sql`
    select count(*) as n from (
      select ${calls.leadId} as lead_id from ${calls}
        where ${calls.userId} = ${userId} and ${calls.calledAt} >= ${start} and ${calls.calledAt} < ${end}
      union
      select ${leads.id} from ${leads}
        where ${leads.sheetCallerId} = ${userId} and ${leads.sheetCalledOn} = ${day} and ${ownSheetCall("leads")}
    ) x`);
  const calledToday = Number((calledRows.rows[0] as { n?: unknown } | undefined)?.n ?? 0);

  const target = me[0]?.dayTarget ?? me[0]?.target ?? 150;
  const left = fresh.filter((l) => l.assignedAt && l.assignedAt < start).length;
  // Carried-over callbacks (next-call date already passed) are not shown in Today's calls for now,
  // so they are left out of every count here too.
  const callbacks = dueToday.length + confirm.length;

  return {
    target,
    callsMade: appMade + sheetMade,
    calledToday,
    shortfallReason: me[0]?.reason ?? null,
    sections: { savedNotDone, overdue, dueToday, confirm, fresh, madeToday: touched },
    counts: { callbacks, left, newToday: fresh.length - left },
    // Leads still to call today: rescheduled calls due today, appointments to confirm, new assigned leads.
    toCall: callbacks + fresh.length,
    // Everything the Today's calls tab lists: the leads still to call plus the calls she made today.
    todaysCalls: callbacks + fresh.length + touched.length,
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

/** Her notes from earlier days, newest first (the Daily report popup shows them beside today's box). */
export async function pastNotes(userId: number, before: string, limit = 60) {
  return db
    .select({ day: dailyStats.date, note: dailyStats.shortfallReason })
    .from(dailyStats)
    .where(and(eq(dailyStats.userId, userId), lt(dailyStats.date, before), isNotNull(dailyStats.shortfallReason)))
    .orderBy(desc(dailyStats.date))
    .limit(limit) as Promise<{ day: string; note: string }[]>;
}

// ---------- "All my leads": every lead she owns, in the same tabs as My queue ----------


export const ALL_TABS = [
  { key: "all", label: "All leads" },
  ...OUTCOME_TABS.map((t) => ({ key: t.key as string, label: t.label as string })),
  { key: "done", label: "Marked as done" },
] as const;
export type AllTab = (typeof ALL_TABS)[number]["key"];
export const isAllTab = (t: string | undefined): t is AllTab => ALL_TABS.some((x) => x.key === t);

/** Search: name, mobile (4+ digits) or district. */
function mineSearch(q: string) {
  const s = q.trim().slice(0, 100);
  if (!s) return undefined;
  const like = `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const digits = s.replace(/\D/g, "");
  return or(
    sql`coalesce(${leads.consumerName}, ${leads.firstName}, '') ilike ${like}`,
    sql`coalesce(${districts.name}, ${leads.districtRaw}, '') ilike ${like}`,
    ...(digits.length >= 4 ? [sql`${leads.mobile} like ${`%${digits}%`}`] : []),
  );
}

/** Date filter on All my leads: by the lead's date (import day when the sheet gave none) or the day she last called it. */
export type DateFilter = { by: "lead" | "called"; from: string | null; to: string | null };

export function dateWhere(d: DateFilter) {
  if (!d.from && !d.to) return undefined;
  const col =
    d.by === "called"
      ? sql`(${leads.lastCalledAt} at time zone 'Asia/Kolkata')::date`
      : sql`coalesce(${leads.leadDate}, (${leads.createdAt} at time zone 'Asia/Kolkata')::date)`;
  return and(d.from ? sql`${col} >= ${d.from}::date` : undefined, d.to ? sql`${col} <= ${d.to}::date` : undefined);
}

/**
 * Her leads for "All my leads": every callable lead, plus any lead she has already called even when it is a
 * repeated sheet row or has no number (those stay out of the queue, but a call made on them must still show).
 */
function mineOrCalled(userId: number) {
  return and(
    eq(leads.ownerId, userId),
    or(and(isNotNull(leads.mobile), isNull(leads.repeatOf)), isNotNull(leads.lastCalledAt)),
  );
}

/** Marked as done on All my leads: every lead she has called (in the app or in the sheet), whatever the outcome. */
const CALLED = sql`(${leads.lastCalledAt} is not null or ${leads.sheetCalledOn} is not null or ${leads.doneOn} is not null)`;

export async function getAllMine(userId: number, tab: AllTab, q: string, dates: DateFilter, page: number, size = 100) {
  const mine = and(mineOrCalled(userId), await inState());
  const search = and(mineSearch(q), dateWhere(dates));
  const inTab =
    tab === "all" ? undefined : tab === "done" ? CALLED : sql`(${BUCKET}) = ${tab}`;

  const [countRows, list] = await Promise.all([
    db
      .select({
        all: sql<number>`count(*)`.mapWith(Number),
        switched: sql<number>`count(*) filter (where (${BUCKET}) = 'switched')`.mapWith(Number),
        again: sql<number>`count(*) filter (where (${BUCKET}) = 'again')`.mapWith(Number),
        appt: sql<number>`count(*) filter (where (${BUCKET}) = 'appt')`.mapWith(Number),
        lost: sql<number>`count(*) filter (where (${BUCKET}) = 'lost')`.mapWith(Number),
        done: sql<number>`count(*) filter (where ${CALLED})`.mapWith(Number),
      })
      .from(leads)
      .leftJoin(districts, eq(districts.id, leads.districtId))
      .where(and(mine, search)),
    db
      .select(cols)
      .from(leads)
      .leftJoin(districts, eq(districts.id, leads.districtId))
      .where(and(mine, search, inTab))
      // Next call soonest first (callbacks waiting at the top), then the most recently called.
      .orderBy(sql`${leads.nextCallAt} asc nulls last`, sql`${leads.lastCalledAt} desc nulls last`, desc(leads.id))
      .limit(size)
      .offset((page - 1) * size),
  ]);
  const counts = countRows[0] ?? { all: 0, switched: 0, again: 0, appt: 0, lost: 0, done: 0 };
  return { counts: counts as Record<AllTab, number>, leads: list };
}

/** Earliest and latest lead date and last-called day among her leads, to pre-fill the date filter on All my leads. */
export async function myDateRange(userId: number) {
  const [r] = await db
    .select({
      leadMin: sql<string | null>`min(coalesce(${leads.leadDate}, (${leads.createdAt} at time zone 'Asia/Kolkata')::date))::text`,
      leadMax: sql<string | null>`max(coalesce(${leads.leadDate}, (${leads.createdAt} at time zone 'Asia/Kolkata')::date))::text`,
      calledMin: sql<string | null>`min((${leads.lastCalledAt} at time zone 'Asia/Kolkata')::date)::text`,
      calledMax: sql<string | null>`max((${leads.lastCalledAt} at time zone 'Asia/Kolkata')::date)::text`,
    })
    .from(leads)
    .where(and(mineOrCalled(userId), await inState()));
  return {
    lead: { from: r?.leadMin ?? null, to: r?.leadMax ?? null },
    called: { from: r?.calledMin ?? null, to: r?.calledMax ?? null },
  };
}
export type MyDateRange = Awaited<ReturnType<typeof myDateRange>>;
