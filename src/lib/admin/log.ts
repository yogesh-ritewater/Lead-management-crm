import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { istDayEnd, istDayStart } from "@/lib/day";

/** What the Activity log can show. Lead events keep their own type names. */
export const LOG_KINDS = [
  { key: "call", label: "Call saved" },
  { key: "assigned", label: "Assigned" },
  { key: "status_changed", label: "Status changed" },
  { key: "edited", label: "Edited" },
  { key: "created", label: "Lead added" },
  { key: "marked_done", label: "Marked done" },
  { key: "reopened", label: "Reopened" },
  { key: "reappeared", label: "Came in again" },
  { key: "import", label: "Import" },
  { key: "export", label: "SolarOps export" },
] as const;
export type LogKind = (typeof LOG_KINDS)[number]["key"];
export const isLogKind = (k: string | undefined): k is LogKind => LOG_KINDS.some((x) => x.key === k);

export type LogFilter = {
  day: string;
  /** a user id, 0 for the system (sheet refresh, imports with no user), or null for everyone */
  userId: number | null;
  kind: LogKind | null;
  leadId: number | null;
};

export type LogRow = {
  kind: LogKind;
  at: Date;
  userId: number | null;
  userName: string | null;
  leadId: number | null;
  leadName: string | null;
  oldValue: string | null;
  newValue: string | null;
};

/**
 * Everything that happened on one day, newest first: calls saved, lead events (assigned, status, edits,
 * added, done…), imports and SolarOps exports, from one combined query.
 */
export async function getLog(f: LogFilter, page: number, size = 100) {
  const from = istDayStart(f.day);
  const to = istDayEnd(f.day);
  const all = sql`
    select 'call' as kind, c.called_at as at, c.user_id, c.lead_id,
      null::text as old_value,
      concat_ws(' · ', c.outcome::text, nullif(c.reason, ''), nullif(c.remarks, '')) as new_value
    from calls c where c.called_at >= ${from} and c.called_at < ${to}
    union all
    select e.type::text, e.at, e.user_id, e.lead_id, e.old_value, e.new_value
    from lead_events e where e.at >= ${from} and e.at < ${to}
    union all
    select 'import', i.uploaded_at, i.uploaded_by, null, null,
      concat(i.batch_no, ' · ', i.file_name, ' · ', i.rows_new, ' new, ', i.rows_duplicate, ' repeated, ', i.rows_invalid, ' not added')
    from imports i where i.uploaded_at >= ${from} and i.uploaded_at < ${to}
    union all
    select 'export', x.exported_at, x.exported_by, null, null, concat(x.rows, ' appointments')
    from solarops_exports x where x.exported_at >= ${from} and x.exported_at < ${to}`;

  const where = sql`where true
    ${f.userId === 0 ? sql`and a.user_id is null` : f.userId ? sql`and a.user_id = ${f.userId}` : sql``}
    ${f.leadId ? sql`and a.lead_id = ${f.leadId}` : sql``}`;

  const [counts, rows] = await Promise.all([
    // Per-kind counts for the day (with the who / lead filters), for the "What" dropdown.
    db.execute<{ kind: LogKind; n: number }>(sql`select a.kind, count(*)::int as n from (${all}) a ${where} group by a.kind`),
    db.execute<{
      kind: LogKind;
      at: string;
      user_id: number | null;
      user_name: string | null;
      lead_id: number | null;
      lead_name: string | null;
      old_value: string | null;
      new_value: string | null;
    }>(sql`
      select a.kind, a.at, a.user_id, u.name as user_name, a.lead_id,
        coalesce(l.consumer_name, l.first_name) as lead_name, a.old_value, a.new_value
      from (${all}) a
      left join users u on u.id = a.user_id
      left join leads l on l.id = a.lead_id
      ${where} ${f.kind ? sql`and a.kind = ${f.kind}` : sql``}
      order by a.at desc
      limit ${size} offset ${(page - 1) * size}`),
  ]);

  const byKind = Object.fromEntries(counts.rows.map((r) => [r.kind, Number(r.n)])) as Partial<Record<LogKind, number>>;
  return {
    byKind,
    total: f.kind ? (byKind[f.kind] ?? 0) : Object.values(byKind).reduce((a, b) => a + (b ?? 0), 0),
    rows: rows.rows.map(
      (r): LogRow => ({
        kind: r.kind,
        at: new Date(r.at),
        userId: r.user_id === null ? null : Number(r.user_id),
        userName: r.user_name,
        leadId: r.lead_id === null ? null : Number(r.lead_id),
        leadName: r.lead_name,
        oldValue: r.old_value,
        newValue: r.new_value,
      }),
    ),
  };
}

/** Everyone who can appear in the log, for the "Who" filter. */
export async function logUsers() {
  const r = await db.execute<{ id: number; name: string; role: string }>(
    sql`select id, name, role from users order by is_active desc, name`,
  );
  return r.rows.map((u) => ({ id: Number(u.id), name: u.name, role: u.role }));
}
