// Recall old leads: leads last called in the Google Sheet, before the CRM, whose call ended with Not answer, Busy,
// Callback or Switch off, and that nobody has called in the app since. Giving one out updates the same lead: new
// telecaller, and a next call on the chosen day, so it shows under "Rescheduled calls" in her Today's calls.
import { inArray, type SQL, sql } from "drizzle-orm";
import { db, leads, telecallerDistricts } from "@/db";
import { atIst } from "@/lib/calls/rules";
import { istDate, istDayEnd, istDayStart } from "@/lib/day";
import { PREFERRED_SOURCES, type PreferredSource } from "@/lib/assign/rules";
import { sourceGroup } from "@/lib/lead-source";
import { andState } from "@/lib/state";
import { type RecallAsk, recallNote, type RecallFilter, type RecallKind, shareOut } from "./rules";

export class RecallError extends Error {}

const intArray = (ids: number[]) => sql`${`{${ids.join(",")}}`}::int[]`;

/**
 * Which of the four a lead is, from the sheet's remark, else from the outcome the sheet load worked out. null = none
 * of them, e.g. "not required" or another company's name, even where the saved outcome says No answer.
 * Spellings are as the telecallers typed them ("swich-off", "calll cut", "not aanswer"); the usual ones come first
 * because comparing is much faster than the patterns.
 */
const KIND = sql`case
  when rem in ('not answer', 'busy', 'call back', 'switch off', 'out of service', 'out of network', 'call cut') then case
    when rem = 'not answer' then case when last_outcome = 'Call back later' then 'callback' else 'noanswer' end
    when rem in ('busy', 'call cut') then 'busy' when rem = 'call back' then 'callback' else 'switched' end
  when rem ~ '(not?\\s*(re?q|int|inr|el|ei|need)|wrong|invalid|ren?ted|ranted)' then null
  when rem ~ '(ca;?l+\\s*bac|call\\s*(later|tomorrow|after|next))' then 'callback'
  when rem ~ '(sw[a-z]*[ -]*[o0]f|switc|ou[tr]\\s*o+f+ |not reach)' then 'switched'
  when rem ~ '(bus[yut]|c[as]?l+\\s*cu)' then 'busy'
  when rem ~ '(answ|n[oi]tb?\\s*a|not?\\s*pick)' then case when last_outcome = 'Call back later' then 'callback' else 'noanswer' end
  when rem ~ '(solar|compa|campa|vend[eo]r)' and last_outcome is distinct from 'Call back later' then null
  when last_outcome = 'No answer' then 'noanswer'
  when last_outcome = 'Busy' then 'busy'
  when last_outcome = 'Switched off' then 'switched'
  when last_outcome = 'Call back later' then 'callback'
end`;

/**
 * "pool": every old lead that may be recalled, with its kind. `waiting` = already on somebody's list for today or
 * later, so it can't be given again; `given` = its next call date was set by a recall; `missed` = recalled before, its day has passed and it was not called.
 */
const pool = (st: SQL, only?: number[]) => sql`
  base as materialized (
    select l.id, l.owner_id, l.district_id, l.lead_date, l.next_call_at, l.last_outcome::text as last_outcome,
      coalesce(l.sheet_called_on, (l.last_called_at at time zone 'Asia/Kolkata')::date) as called_on,
      lower(btrim(coalesce((
        select substring(e.new_value from 'remarks: "(.*?)"(?: · (?:field expert |lead date "|units "|bill "|follow-up ")|$)')
        from lead_events e where e.lead_id = l.id and e.new_value like 'From the Google Sheet:%' order by e.at desc limit 1), ''))) as rem
    from leads l
    where l.sheet_row is not null and l.mobile is not null and l.repeat_of is null
      and l.status in ('In progress', 'Callback scheduled')
      and l.last_called_at < ${istDayStart(istDate())}
      and not exists (select 1 from calls c where c.lead_id = l.id)
      ${only ? sql`and l.id = any(${intArray(only)})` : sql``} ${st}
  ),
  pool as materialized (
    select b.*, ${KIND} as kind,
      coalesce(b.next_call_at >= ${istDayStart(istDate())}, false) as waiting,
      given, given and b.next_call_at < ${istDayStart(istDate())} as missed
    from base b cross join lateral (select b.next_call_at is not null and exists (
      select 1 from lead_events e where e.lead_id = b.id and e.type = 'edited'
        and e.new_value = ${recallNote("")} || (b.next_call_at at time zone 'Asia/Kolkata')::date::text) as given) g
  )`;

/** Recall leads on these people's lists for `day` that are not called yet: what Clear and Remove take back. (pool as p) */
const onList = (userIds: number[], day: string) => sql`(p.given and p.owner_id = any(${intArray(userIds)})
  and p.next_call_at >= ${istDayStart(day)} and p.next_call_at < ${istDayEnd(day)})`;

const dates = (f: RecallFilter) => sql`
  ${f.from ? sql`and called_on >= ${f.from}::date` : sql``} ${f.to ? sql`and called_on <= ${f.to}::date` : sql``}`;

const all = (f: RecallFilter, clear: number[], day: string) => sql`kind = any(${`{${f.kinds.join(",")}}`}::text[])
  and (not waiting or ${onList(clear, day)}) ${dates(f)}   ${f.missed ? sql`and missed` : sql``}`;

/** Runs one of the big pool queries with Postgres's JIT off, for this query only: compiling took 3 times as long as reading. */
const read = <T extends Record<string, unknown>>(q: SQL) =>
  db.transaction(async (tx) => {
    await tx.execute(sql`set local jit = off`);
    return tx.execute<T>(q);
  });

export type RecallCounts = {
  /** Leads all the filters together leave. */
  total: number;
  /** Per remark: counted with the other filters, so each number says what choosing it gives. */
  kinds: Record<RecallKind, number>;
  /** The lead sources a telecaller can be given first, most leads first. */
  sources: { source: PreferredSource; n: number }[];
  missed: number;
  /** Recall leads on each telecaller's list for `day`, not called yet. */
  waiting: { userId: number; n: number }[];
};

export async function recallCounts(f: RecallFilter, day: string): Promise<RecallCounts> {
  const rows = (
    await read<{
      kind: RecallKind; source: string; owner_id: number | null;
      missed: boolean | null; n: string; waiting: string;
    }>(sql`
      with ${pool(await andState("l"))}
      -- Counted per source as written first, so the source patterns run once per spelling, not once per lead.
      select kind, ${sourceGroup} as source, owner_id, missed, n, waiting from (
      select p.kind, leads.lead_source, p.owner_id, p.missed,
        count(*) filter (where not p.waiting ${dates(f)}) as n,
        count(*) filter (where p.given and p.next_call_at >= ${istDayStart(day)} and p.next_call_at < ${istDayEnd(day)}) as waiting
      from pool p join leads on leads.id = p.id
      where p.kind is not null
      group by 1, 2, 3, 4) as leads`)
  ).rows.map((r) => ({ ...r, n: Number(r.n), waiting: Number(r.waiting), missed: !!r.missed }));

  type Row = (typeof rows)[number];
  const ok = {
    kind: (r: Row) => f.kinds.includes(r.kind),
    missed: (r: Row) => !f.missed || r.missed,
  };
  /** Rows passing every filter except one. */
  const but = (skip?: keyof typeof ok) =>
    rows.filter((r) => (Object.keys(ok) as (keyof typeof ok)[]).every((k) => k === skip || ok[k](r)));
  const sum = (list: Row[]) => list.reduce((s, r) => s + r.n, 0);
  const sources = new Map<string, number>();
  for (const r of but()) sources.set(r.source, (sources.get(r.source) ?? 0) + r.n);
  const byKind = but("kind");
  const kinds = { noanswer: 0, busy: 0, callback: 0, switched: 0 } as Record<RecallKind, number>;
  for (const r of byKind) kinds[r.kind] += r.n;
  const waiting = new Map<number, number>();
  for (const r of rows) if (r.owner_id !== null && r.waiting) waiting.set(r.owner_id, (waiting.get(r.owner_id) ?? 0) + r.waiting);
  return {
    total: sum(but()),
    kinds,
    sources: PREFERRED_SOURCES.map((source) => ({ source, n: sources.get(source) ?? 0 })).sort((a, b) => b.n - a.n),
    missed: sum(but("missed").filter((r) => r.missed)),
    waiting: [...waiting].map(([userId, n]) => ({ userId, n })),
  };
}

export type RecallLead = {
  id: number;
  name: string | null;
  mobile: string | null;
  district: string | null;
  source: string | null;
  /** In one of the districts she covers. */
  own: boolean;
  kind: RecallKind;
  calledOn: string | null;
  owner: string | null;
};

/**
 * The exact leads each person would get, newest lead date first. Writes nothing.
 * clear = people whose recall leads for `day` are taken back first: those leads are in the pool again.
 */
export async function previewRecall(asks: RecallAsk[], f: RecallFilter, clear: number[] = [], day = istDate()): Promise<{ userId: number; leads: RecallLead[] }[]> {
  const wanted = asks.filter((a) => a.count > 0);
  if (!wanted.length) return [];
  const [found, links] = await Promise.all([
    read<{ id: number; district_id: number | null; kind: RecallKind; called_on: string | null; source: string }>(sql`
      with ${pool(await andState("l"))}
      select p.id, p.district_id, p.kind, p.called_on::text, ${sourceGroup} as source
      from pool p join leads on leads.id = p.id where ${all(f, clear, day)} order by p.lead_date desc nulls last, p.id desc`),
    db.select().from(telecallerDistricts).where(inArray(telecallerDistricts.userId, wanted.map((a) => a.userId))),
  ]);
  const covers = new Map<number, Set<number>>();
  for (const l of links) covers.set(l.userId, (covers.get(l.userId) ?? new Set()).add(l.districtId));
  const lists = shareOut(found.rows.map((r) => ({ id: r.id, districtId: r.district_id, source: r.source })), wanted, covers);

  const ids = [...lists.values()].flat();
  const info = ids.length
    ? (
        await db.execute<{ id: number; name: string | null; mobile: string | null; district: string | null; owner: string | null }>(sql`
          select l.id, coalesce(l.consumer_name, l.first_name) as name, l.mobile, d.name as district, u.name as owner
          from leads l left join districts d on d.id = l.district_id left join users u on u.id = l.owner_id
          where l.id = any(${intArray(ids)})`)
      ).rows
    : [];
  const infoOf = new Map(info.map((r) => [r.id, r]));
  const poolOf = new Map(found.rows.map((r) => [r.id, r]));
  return [...lists].map(([userId, list]) => ({
    userId,
    leads: list.map((id) => {
      const p = poolOf.get(id)!;
      const own = p.district_id !== null && !!covers.get(userId)?.has(p.district_id);
      return { ...infoOf.get(id)!, kind: p.kind, calledOn: p.called_on, source: p.source, own };
    }),
  }));
}

/** A time as readable text with its zone ("2026-12-14 12:00:00.000+05:30"), so it can be read back exactly. */
const istText = (at: SQL) => sql`(to_char(${at} at time zone 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI:SS.MS') || '+05:30')`;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Locks these leads and the clear people's leads for the day, always in id order. */
const lock = (tx: Tx, ids: number[], clear: number[], day: string) =>
  tx.execute(sql`select id from leads where id = any(${intArray(ids)}) or (owner_id = any(${intArray(clear)})
    and next_call_at >= ${istDayStart(day)} and next_call_at < ${istDayEnd(day)}) order by id for update`);

/**
 * Takes back these people's recall leads for `day` that are not called yet: each lead goes back exactly as it was
 * before that recall (telecaller, assigned date, next call) and can be recalled again. Called leads stay.
 */
async function takeBack(tx: Tx, userIds: number[], actorId: number, day: string, st: SQL): Promise<number> {
  if (!userIds.length) return 0;
  const ids = (await tx.execute<{ id: number }>(sql`with ${pool(st)} select p.id from pool p where p.kind is not null and ${onList(userIds, day)}`)).rows.map((r) => r.id);
  if (!ids.length) return 0;
  // Recalls made before the earlier state was kept have only the telecaller: assigned date = the sheet's call.
  const back = await tx.execute(sql`
    with was as (
      select distinct on (e.lead_id) e.lead_id,
        coalesce(substring(e.old_value from '\\(#(\\d+)\\) · assigned '), substring(e.old_value from '^\\d+$'))::int as owner,
        case when e.old_value ~ '^\\d+$' then l.last_called_at
          else nullif(substring(e.old_value from ' · assigned (.+) · next call '), 'none')::timestamptz end as assigned,
        nullif(substring(e.old_value from ' · next call (.+)$'), 'none')::timestamptz as next
      from lead_events e join leads l on l.id = e.lead_id
      where e.lead_id = any(${intArray(ids)}) and e.type = 'edited' and e.new_value = ${recallNote(day)}
      order by e.lead_id, e.id desc
    ), done as (
      update leads l set owner_id = was.owner, assigned_at = was.assigned, next_call_at = was.next, updated_at = now()
      from was where l.id = was.lead_id returning l.id, l.owner_id
    )
    insert into lead_events (lead_id, user_id, type, new_value)
    select d.id, ${actorId}::int, 'edited', 'Recall taken back: ' || coalesce('with ' || u.name || ' again', 'unassigned again')
    from done d left join users u on u.id = d.owner_id returning id`);
  return back.rows.length;
}

/** Remove button in the popup: takes one telecaller's uncalled recall leads for the day back now. */
export async function removeRecall(userId: number, actorId: number, day: string): Promise<number> {
  const st = await andState("l");
  return db.transaction(async (tx) => {
    await lock(tx, [], [userId], day);
    return takeBack(tx, [userId], actorId, day, st);
  });
}

/**
 * Gives out exactly these leads for `day`, or throws RecallError and changes nothing (a lead was called, given to
 * somebody or closed since the preview). The clear people first give back that day's uncalled recall leads. Two managers at once: the second waits, then is refused.
 */
export async function assignRecall(
  lists: { userId: number; leadIds: number[] }[],
  actorId: number,
  day: string,
  clear: number[] = [],
): Promise<Map<number, number>> {
  const ids = lists.flatMap((l) => l.leadIds);
  if (new Set(ids).size !== ids.length) throw new RecallError("The same lead is in two lists. Nothing was assigned: preview again.");
  const given = new Map<number, number>();
  if (!ids.length) return given;
  const st = await andState("l");
  return db.transaction(async (tx) => {
    // Lock first (in id order, so two managers can't block each other), then look again at what may be given.
    await lock(tx, ids, clear, day);
    await takeBack(tx, clear, actorId, day, st);
    const free = (
      await tx.execute<{ id: number }>(sql`with ${pool(st, ids)} select id from pool where kind is not null and not waiting`)
    ).rows.length;
    if (free !== ids.length)
      throw new RecallError(`${ids.length - free} of these leads were called, assigned or changed since the list was made. Nothing was assigned: preview again.`);
    // For a later day: dated that day, so it counts for that day (as on Assign).
    const assignedAt = day > istDate() ? istDayStart(day) : new Date();
    for (const { userId, leadIds } of lists) {
      if (!leadIds.length) continue;
      // History, written before the change. The recall line keeps how the lead was, so it can be taken back exactly.
      await tx.execute(sql`
        insert into lead_events (lead_id, user_id, type, old_value, new_value)
        select l.id, ${actorId}::int, x.type::lead_event_type,
          case x.type when 'edited' then concat(coalesce('With ' || u.name || ' (#' || u.id || ')', 'Unassigned'),
            ' · assigned ', coalesce(${istText(sql`l.assigned_at`)}, 'none'), ' · next call ', coalesce(${istText(sql`l.next_call_at`)}, 'none')) else l.owner_id::text end, x.text
        from leads l left join users u on u.id = l.owner_id cross join (values ('edited', ${recallNote(day)}::text), ('assigned', ${String(userId)}::text)) as x(type, text)
        where l.id = any(${intArray(leadIds)})`);
      await tx.update(leads).set({ ownerId: userId, assignedAt, nextCallAt: atIst(day) }).where(inArray(leads.id, leadIds));
      given.set(userId, leadIds.length);
    }
    return given;
  });
}
