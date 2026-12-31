// What was recalled before, for the History panel on the Recall page. Read from the history line every recall writes on
// each lead, so nothing extra is saved. One entry = the leads one telecaller got in one go.
import { type SQL, sql } from "drizzle-orm";
import { db } from "@/db";
import { istDate } from "@/lib/day";
import { sourceGroup } from "@/lib/lead-source";
import { andState } from "@/lib/state";
import { recallNote } from "./rules";

/**
 * "g": every lead given by a recall, and what became of it. A lead can be recalled again later, so only what happened
 * before its next recall line (given again or taken back) counts for this one.
 */
const given = (st: SQL) => sql`
  line as (
    select e.id, e.lead_id, e.user_id, e.at, e.old_value, e.new_value,
      lead(e.at) over w as next_at, lead(e.new_value) over w as next_value, lead(e.user_id) over w as next_by
    from lead_events e where e.type = 'edited' and e.new_value like 'Recall %'
    window w as (partition by e.lead_id order by e.id)
  ),
  g as (
    select line.id, line.lead_id, line.user_id as by_id, line.at, line.old_value, line.next_at, line.next_by, a.to_id,
      right(line.new_value, 10) as day, c.outcome, c.called_at,
      case when c.called_at is not null then 'called'
        when line.next_value like 'Recall taken back%' then 'back'
        when line.next_at is null and right(line.new_value, 10) >= ${istDate()} then 'waiting'
        else 'missed' end as result
    from line join leads on leads.id = line.lead_id
      cross join lateral (select x.new_value::int as to_id from lead_events x
        where x.lead_id = line.lead_id and x.at = line.at and x.type = 'assigned' order by x.id desc limit 1) a
      left join lateral (select k.outcome::text as outcome, k.called_at from calls k
        where k.lead_id = line.lead_id and k.called_at >= line.at and (line.next_at is null or k.called_at < line.next_at)
        order by k.called_at limit 1) c on true
    where line.new_value like ${`${recallNote("")}%`} ${st}
  )`;

export type RecallResultKey = "called" | "back" | "waiting" | "missed";
export type RecallBatch = {
  /** The exact time, as text: with the telecaller it names the entry. */
  at: string;
  /** Day it was given (India), and the time to show. */
  on: string;
  time: string;
  day: string;
  userId: number;
  name: string;
  by: string | null;
  given: number;
  /** Lead dates of these leads: earliest and latest. null = none has a date. */
  from: string | null;
  to: string | null;
} & Record<RecallResultKey, number>;

/** The entries of the latest `days` days with a recall, newest first (whole days), and how many such days there are. */
export async function recallHistory(days: number): Promise<{ total: number; batches: RecallBatch[] }> {
  const st = await andState("leads");
  const { rows } = await db.execute<RecallBatch & { given_at: unknown; nth: number; total: number }>(sql`
    with ${given(st)}, entry as (
    select g.at as given_at, g.at::text as at, to_char(g.at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as "on",
      to_char(g.at at time zone 'Asia/Kolkata', 'FMHH12:MI am') as time, g.day, g.to_id as "userId", t.name, b.name as by,
      count(*)::int as given, min(leads.lead_date)::text as "from", max(leads.lead_date)::text as "to",
      count(*) filter (where result = 'called')::int as called, count(*) filter (where result = 'back')::int as back,
      count(*) filter (where result = 'waiting')::int as waiting, count(*) filter (where result = 'missed')::int as missed
    from g join leads on leads.id = g.lead_id join users t on t.id = g.to_id left join users b on b.id = g.by_id
    group by g.at, g.day, g.to_id, t.name, b.name
    ), numbered as (select *, (dense_rank() over (order by "on" desc))::int as nth from entry)
    select *, (max(nth) over ())::int as total from numbered order by given_at desc, name`);
  return { total: rows[0]?.total ?? 0, batches: rows.filter((r) => r.nth <= days).map(({ total: _t, nth: _n, given_at: _g, ...r }) => r) };
}

export type RecallBatchLead = {
  id: number;
  name: string | null;
  mobile: string | null;
  district: string | null;
  source: string;
  /** Telecaller before this recall. null = unassigned. */
  before: string | null;
  result: RecallResultKey;
  outcome: string | null;
  /** When it was called or taken back (India), and who took it back. */
  when: string | null;
  backBy: string | null;
};

/** The leads of one entry. */
export async function recallBatch(at: string, userId: number): Promise<RecallBatchLead[]> {
  const st = await andState("leads");
  const { rows } = await db.execute<RecallBatchLead>(sql`
    with ${given(sql`${st} and line.at = ${at}::timestamptz`)}
    select leads.id, coalesce(leads.consumer_name, leads.first_name) as name, leads.mobile, d.name as district, ${sourceGroup} as source,
      p.name as before, g.result, g.outcome, case when g.result = 'back' then bb.name end as "backBy",
      to_char((case g.result when 'called' then g.called_at when 'back' then g.next_at end) at time zone 'Asia/Kolkata', 'DD Mon, FMHH12:MI am') as "when"
    from g join leads on leads.id = g.lead_id left join districts d on d.id = leads.district_id
      left join users p on p.id = coalesce(substring(g.old_value from '\\(#(\\d+)\\) · assigned '), substring(g.old_value from '^\\d+$'))::int
      left join users bb on bb.id = g.next_by
    where g.to_id = ${userId} order by g.id`);
  return rows;
}
