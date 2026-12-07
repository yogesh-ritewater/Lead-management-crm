// Nightly job (spec §5, §9 week 4): close unreachable leads and finalise yesterday's daily stats.
// Run once a night after midnight IST: `npm run job:nightly`, or GET /api/cron/nightly with the CRON_SECRET.
import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { dailyStats, db, leadEvents, leads, users } from "@/db";
import { UNANSWERED } from "@/lib/calls/rules";
import { istDate, istDayEnd, istDayStart } from "@/lib/day";

export const UNREACHABLE_CALLS = 6;
export const UNREACHABLE_DAYS = 7;

const unanswered = sql.join(UNANSWERED.map((o) => sql`${o}`), sql`, `);

/** In-progress leads with 6+ unanswered calls (since the last answered one) spread over 7+ days → Unreachable. */
export async function closeUnreachable(): Promise<number[]> {
  const res = await db.execute<{ lead_id: number }>(sql`
    with last_answered as (
      select lead_id, max(called_at) as t from calls where outcome not in (${unanswered}) group by lead_id
    )
    select c.lead_id
    from calls c
    join leads l on l.id = c.lead_id
    left join last_answered la on la.lead_id = c.lead_id
    where l.status = 'In progress'
      and c.outcome in (${unanswered})
      and (la.t is null or c.called_at > la.t)
    group by c.lead_id
    having count(*) >= ${UNREACHABLE_CALLS}
       and max(c.called_at) - min(c.called_at) >= make_interval(days => ${UNREACHABLE_DAYS})
  `);
  const ids = res.rows.map((r) => Number(r.lead_id));
  if (!ids.length) return [];
  return db.transaction(async (tx) => {
    const closed = await tx
      .update(leads)
      .set({ status: "Unreachable", nextCallAt: null })
      .where(and(inArray(leads.id, ids), eq(leads.status, "In progress")))
      .returning({ id: leads.id });
    if (closed.length)
      await tx.insert(leadEvents).values(
        closed.map((c) => ({ leadId: c.id, userId: null, type: "status_changed" as const, oldValue: "In progress", newValue: "Unreachable" })),
      );
    return closed.map((c) => c.id);
  });
}

/** One daily_stats row per active telecaller for `day`, counters recounted from the calls table. */
export async function finaliseStats(day: string): Promise<number> {
  const from = istDayStart(day);
  const to = istDayEnd(day);
  const tcs = await db
    .select({ id: users.id, target: users.dailyTarget })
    .from(users)
    .where(and(eq(users.role, "telecaller"), eq(users.isActive, true)));
  if (!tcs.length) return 0;
  await db
    .insert(dailyStats)
    .values(tcs.map((t) => ({ userId: t.id, date: day, target: t.target })))
    .onConflictDoNothing();
  await db.execute(sql`
    update daily_stats d set
      calls_made = coalesce(x.made, 0),
      connected = coalesce(x.conn, 0),
      appointments = coalesce(x.appt, 0)
    from (select u.id as user_id,
                 count(c.id) as made,
                 count(c.id) filter (where c.outcome not in (${unanswered})) as conn,
                 count(c.id) filter (where c.outcome = 'Appointment booked') as appt
          from users u
          left join calls c on c.user_id = u.id and c.called_at >= ${from} and c.called_at < ${to}
          group by u.id) x
    where d.user_id = x.user_id and d.date = ${day}
  `);
  return tcs.length;
}

/** The IST day before `today`. */
export const yesterday = (today = istDate()) => istDate(new Date(istDayStart(today).getTime() - 1));

export async function runNightly(day = yesterday()) {
  const unreachable = await closeUnreachable();
  const statsRows = await finaliseStats(day);
  return { day, unreachable: unreachable.length, unreachableIds: unreachable, statsRows };
}
