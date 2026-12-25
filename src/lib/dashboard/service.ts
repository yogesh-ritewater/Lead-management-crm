// Manager dashboard (spec 4.7). Every number is computed live from the database.
import { type SQL, sql } from "drizzle-orm";
import { db } from "@/db";
import { UNANSWERED } from "@/lib/calls/rules";
import { ownSheetCall } from "@/lib/calls/sheet";
import { addWorkDays, istDayEnd, istDayStart } from "@/lib/day";
import { andState } from "@/lib/state";

const unanswered = sql.join(UNANSWERED.map((o) => sql`${o}`), sql`, `);
const CALLBACK = sql`('In progress', 'Callback scheduled')`;
const OPEN = sql`('New', 'In progress', 'Callback scheduled', 'Appointment booked')`;

/**
 * Every call: the ones logged in the app plus the one call per lead recorded in the Google Sheet
 * ("Called on" date and telecaller, counted at 12:00 IST). The sheet has no outcome per call, so its stage stands in:
 * an appointment, not interested, interested or already installed means the call connected; "Assigned" or blank
 * leaves the outcome unknown, so the call counts as made but not as connected.
 */
const allCalls = (st: SQL) => sql`(
  select c.lead_id, c.user_id, c.called_at, c.outcome::text as outcome from calls c join leads l on l.id = c.lead_id where true ${st}
  union all
  select l.id, l.sheet_caller_id, (l.sheet_called_on::timestamp at time zone 'Asia/Kolkata') + interval '12 hours',
    case
      when l.sheet_stage in ('Appointment Fixed', 'Vendor Briefed', 'Survey Done', 'Proposal Sent', 'Sale Closed', 'Installed') then 'Appointment booked'
      when l.sheet_stage = 'Lost / Not Interested' then 'Not interested'
      when l.sheet_stage = 'Interested - Call Later' then 'Call back later'
      when l.sheet_stage = 'Already Installed' then 'Already installed'
    end
  from leads l where l.sheet_called_on is not null and ${ownSheetCall("l")} ${st}
)`;
/** Every call in the chosen state (see allCalls). */
const stateCalls = async () => allCalls(await andState("l"));
const CONNECTED = sql`(c.outcome is not null and c.outcome not in (${unanswered}))`;

async function rows<T>(q: ReturnType<typeof sql>): Promise<T[]> {
  return (await db.execute(q)).rows as T[];
}
const num = (v: unknown) => Number(v ?? 0);

/** Headline numbers for one day. */
export async function todayFigures(day: string) {
  const from = istDayStart(day);
  const to = istDayEnd(day);
  const st = await andState("leads");
  const ALL_CALLS = await stateCalls();
  const [r] = await rows<Record<string, string>>(sql`
    select
      -- Leads copied from the Google Sheet (sheet_row set) are old leads, not new ones, so they are left out.
      (select count(*) from leads where created_at >= ${from} and created_at < ${to} and sheet_row is null ${st}) as new_leads,
      (select count(*) from leads where status in ${CALLBACK} and next_call_at >= ${from} and next_call_at < ${to} ${st}) as due_today,
      (select count(*) from leads where status in ${CALLBACK} and next_call_at < ${from} ${st}) as overdue,
      (select count(*) from ${ALL_CALLS} c where c.called_at >= ${from} and c.called_at < ${to}) as calls_made,
      (select count(*) from ${ALL_CALLS} c where c.called_at >= ${from} and c.called_at < ${to} and c.outcome = 'Appointment booked') as appointments`);
  return {
    newLeads: num(r.new_leads),
    dueToday: num(r.due_today),
    overdue: num(r.overdue),
    callsMade: num(r.calls_made),
    appointments: num(r.appointments),
  };
}

/** Callbacks past their date, by how many days late (IST calendar days). */
export async function ageing(day: string) {
  const st = await andState("leads");
  const [r] = await rows<Record<string, string>>(sql`
    with late as (
      select (${day}::date - (next_call_at at time zone 'Asia/Kolkata')::date) as d
      from leads where status in ${CALLBACK} and next_call_at < ${istDayStart(day)} ${st}
    )
    select count(*) filter (where d between 1 and 2) as a,
           count(*) filter (where d between 3 and 7) as b,
           count(*) filter (where d >= 8) as c
    from late`);
  return { d1to2: num(r.a), d3to7: num(r.b), d8plus: num(r.c) };
}

/** Lead date in the range (falls back to the day it was imported). */
const inRange = (from: string, to: string) =>
  sql`coalesce(l.lead_date, (l.created_at at time zone 'Asia/Kolkata')::date) between ${from}::date and ${to}::date`;

const reached = sql`(l.last_called_at is not null or l.attempts > 0)`;
const booked = sql`(l.status in ('Appointment booked', 'Exported to SolarOps')
  or exists (select 1 from appointments a where a.lead_id = l.id and a.status <> 'cancelled'))`;
const interested = sql`(l.status in ('Callback scheduled', 'Appointment booked', 'Exported to SolarOps') or ${booked}
  or exists (select 1 from calls c where c.lead_id = l.id and c.outcome in ('Interested', 'Call back later')))`;
const exported = sql`(l.status = 'Exported to SolarOps' or exists (select 1 from appointments a where a.lead_id = l.id and a.exported_at is not null))`;

/** Leads whose lead date is in the range, and how far each got. */
export async function funnel(from: string, to: string) {
  const st = await andState("l");
  const [r] = await rows<Record<string, string>>(sql`
    select count(*) as imported,
           count(*) filter (where ${reached}) as contacted,
           count(*) filter (where ${interested}) as interested,
           count(*) filter (where ${booked}) as booked,
           count(*) filter (where ${exported}) as exported
    from leads l where ${inRange(from, to)} ${st}`);
  return [
    { label: "Imported", value: num(r.imported) },
    { label: "Contacted", value: num(r.contacted) },
    { label: "Interested", value: num(r.interested) },
    { label: "Appointment booked", value: num(r.booked) },
    { label: "Exported to SolarOps", value: num(r.exported) },
  ];
}

export type BreakdownRow = { key: string; leads: number; contacted: number; booked: number };

/** The same lead cohort split by lead source, district or batch. */
export async function breakdown(by: "source" | "district" | "batch", from: string, to: string): Promise<BreakdownRow[]> {
  const key =
    by === "source"
      ? sql`case when l.lead_source ~* '^[[:space:]]*vl' then 'Inbound' else coalesce(l.lead_source, '(none)') end`
      : by === "district"
        ? // No district: "(unclear)" = a place is written (District or address) but could not be matched.
          sql`coalesce(d.name, case when nullif(trim(l.district_raw), '') is not null or nullif(trim(l.address), '') is not null
                                    then '(unclear)' else '(no district)' end)`
        : sql`coalesce('Batch ' || b.id || ' · ' || b.platform || coalesce(' · ' || bd.name, ''), '(no batch)')`;
  const r = await rows<Record<string, string>>(sql`
    select ${key} as key, count(*) as leads,
           count(*) filter (where ${reached}) as contacted,
           count(*) filter (where ${booked}) as booked
    from leads l
    left join districts d on d.id = l.district_id
    left join batches b on b.id = l.batch_id
    left join districts bd on bd.id = b.district_id
    where ${inRange(from, to)} ${await andState("l")}
    group by 1 order by count(*) desc limit 200`);
  return r.map((x) => ({ key: x.key, leads: num(x.leads), contacted: num(x.contacted), booked: num(x.booked) }));
}

export type TelecallerRow = {
  id: number;
  name: string;
  assigned: number;
  calls: number;
  connected: number;
  appointments: number;
  overdue: number;
};

/** Per telecaller: open leads now, calls in the range, overdue callbacks now. */
export async function telecallerTable(from: string, to: string, today: string): Promise<TelecallerRow[]> {
  const start = istDayStart(from);
  const end = istDayEnd(to);
  const st = await andState("l");
  const ALL_CALLS = allCalls(st);
  const r = await rows<Record<string, string>>(sql`
    select u.id, u.name,
      (select count(*) from leads l where l.owner_id = u.id and l.status in ${OPEN} ${st}) as assigned,
      coalesce(ac.calls, 0) as calls,
      coalesce(ac.connected, 0) as connected,
      coalesce(ac.appointments, 0) as appointments,
      (select count(*) from leads l where l.owner_id = u.id and l.status in ${CALLBACK} and l.next_call_at < ${istDayStart(today)} ${st}) as overdue
    from users u
    left join (
      select c.user_id, count(*) as calls,
        count(*) filter (where ${CONNECTED}) as connected,
        count(*) filter (where c.outcome = 'Appointment booked') as appointments
      from ${ALL_CALLS} c where c.called_at >= ${start} and c.called_at < ${end}
      group by c.user_id
    ) ac on ac.user_id = u.id
    where u.role = 'telecaller' and u.is_active order by u.name`);
  return r.map((x) => ({
    id: num(x.id),
    name: x.name,
    assigned: num(x.assigned),
    calls: num(x.calls),
    connected: num(x.connected),
    appointments: num(x.appointments),
    overdue: num(x.overdue),
  }));
}

/**
 * A telecaller's target for a day = the leads a manager gave her for that day (Assign today / tomorrow), as they
 * stand now: leads taken back since don't count. Same rule as "Given today" on Assign. Needs "u" and "d" in scope.
 */
const givenForDay = (st: SQL) => sql`(select count(*) from leads l where l.owner_id = u.id
  and l.assigned_at >= (d.day::timestamp at time zone 'Asia/Kolkata')
  and l.assigned_at < ((d.day + 1)::timestamp at time zone 'Asia/Kolkata')
  and exists (select 1 from lead_events e where e.lead_id = l.id and e.type = 'assigned'
    and e.user_id is not null and e.new_value = l.owner_id::text) ${st})`;

export type TargetCell = { day: string; calls: number; target: number; onLeave: boolean; reason: string | null };

/** Calls against target (the leads given for that day) for today and the 5 working days before it, per telecaller. */
export async function targetHistory(today: string): Promise<{ days: string[]; rows: { name: string; cells: TargetCell[] }[] }> {
  const days = [5, 4, 3, 2, 1, 0].map((n) => addWorkDays(today, -n));
  const ALL_CALLS = await stateCalls();
  const st = await andState("l");
  const r = await rows<Record<string, string | boolean | null>>(sql`
    select u.id, u.name, d.day::text as day,
      ${givenForDay(st)} as target,
      coalesce(s.on_leave, false) as on_leave,
      s.shortfall_reason as reason,
      (select count(*) from ${ALL_CALLS} c where c.user_id = u.id
         and c.called_at >= (d.day::timestamp at time zone 'Asia/Kolkata')
         and c.called_at < ((d.day + 1)::timestamp at time zone 'Asia/Kolkata')) as calls
    from users u
    cross join unnest(array[${sql.join(days.map((d) => sql`${d}::date`), sql`, `)}]) as d(day)
    left join daily_stats s on s.user_id = u.id and s.date = d.day
    where u.role = 'telecaller' and u.is_active
    order by u.name, d.day`);
  const byName = new Map<string, TargetCell[]>();
  for (const x of r) {
    const list = byName.get(String(x.name)) ?? [];
    list.push({ day: String(x.day), calls: num(x.calls), target: num(x.target), onLeave: Boolean(x.on_leave), reason: (x.reason as string) ?? null });
    byName.set(String(x.name), list);
  }
  return { days, rows: [...byName.entries()].map(([name, cells]) => ({ name, cells })) };
}

export type DayNoteRow = { day: string; userId: number; name: string; calls: number; target: number; onLeave: boolean; note: string | null };

/** Every active telecaller's calls against target and note, for each day from..to (latest day first). */
export async function notesRange(from: string, to: string, userId: number | null): Promise<DayNoteRow[]> {
  const ALL_CALLS = await stateCalls();
  const st = await andState("l");
  const r = await rows<Record<string, string | boolean | null>>(sql`
    select d.day::text as day, u.id, u.name,
      ${givenForDay(st)} as target,
      coalesce(s.on_leave, false) as on_leave,
      s.shortfall_reason as note,
      (select count(*) from ${ALL_CALLS} c where c.user_id = u.id
         and c.called_at >= (d.day::timestamp at time zone 'Asia/Kolkata')
         and c.called_at < ((d.day + 1)::timestamp at time zone 'Asia/Kolkata')) as calls
    from generate_series(${to}::date, ${from}::date, interval '-1 day') as g(x)
    cross join lateral (select g.x::date as day) d
    cross join users u
    left join daily_stats s on s.user_id = u.id and s.date = d.day
    where u.role = 'telecaller' and u.is_active ${userId ? sql`and u.id = ${userId}` : sql``}
    order by d.day desc, (s.shortfall_reason is null), u.name`);
  return r.map((x) => ({
    day: String(x.day),
    userId: num(x.id),
    name: String(x.name),
    calls: num(x.calls),
    target: num(x.target),
    onLeave: Boolean(x.on_leave),
    note: (x.note as string) ?? null,
  }));
}

/** Unassigned, never-called leads, and how long they take at the recent pace of first calls. */
export async function backlog(today: string) {
  const since = istDayStart(addWorkDays(today, -5));
  const until = istDayStart(today);
  const st = await andState("leads");
  const ALL_CALLS = await stateCalls();
  const [r] = await rows<Record<string, string>>(sql`
    select
      (select count(*) from leads where owner_id is null and status = 'New' and attempts = 0 ${st}) as waiting,
      (select count(*) from (select c.lead_id, min(c.called_at) m from ${ALL_CALLS} c group by c.lead_id) f
         where f.m >= ${since} and f.m < ${until}) as first_calls`);
  const waiting = num(r.waiting);
  const perDay = num(r.first_calls) / 5;
  return { waiting, perDay: Math.round(perDay), days: perDay > 0 ? Math.ceil(waiting / perDay) : null };
}
