"use server";

import { desc, eq, sql } from "drizzle-orm";
import { db, imports, leads, states, users } from "@/db";
import { requireAssigner } from "@/lib/dal";
import { syncConfigured } from "@/lib/gsheet/sync";
import { activeStates, currentStateId, importsOf } from "@/lib/state";

export async function loadImportPage() {
  await requireAssigner();
  const [list, current] = await Promise.all([activeStates(), currentStateId()]);
  return { states: list.map((s) => ({ id: s.id, name: s.name })), current };
}

/** state: the one chosen on the page; null = all states. */
export async function loadRecentImports(state: number | null) {
  await requireAssigner();
  const rows = await db
    .select({
      id: imports.id,
      batchNo: imports.batchNo,
      batchDate: imports.batchDate,
      fileName: imports.fileName,
      source: imports.source,
      stateId: imports.stateId,
      state: states.name,
      by: users.name,
      at: imports.uploadedAt,
      total: imports.rowsTotal,
      fresh: imports.rowsNew,
      dup: imports.rowsDuplicate,
      invalid: imports.rowsInvalid,
      synced: imports.sheetSyncedAt,
      sheetRows: imports.sheetRows,
    })
    .from(imports)
    .leftJoin(users, eq(users.id, imports.uploadedBy))
    .leftJoin(states, eq(states.id, imports.stateId))
    .where(importsOf(Number(state) || null))
    .orderBy(desc(imports.id))
    .limit(20);
  // Of each batch's duplicates, how many were already in the CRM (the rest were the same number twice in the file).
  const inCrm = new Map<number, number>();
  if (rows.length) {
    const r = await db.execute<{ id: number; n: number }>(sql`
      select i.id, count(distinct e.lead_id)::int as n from imports i join lead_events e on ${alreadyInCrm}
      where i.id in (${sql.join(rows.map((x) => sql`${x.id}`), sql`, `)}) group by i.id`);
    for (const x of r.rows) inCrm.set(Number(x.id), Number(x.n));
  }
  return { rows: rows.map((x) => ({ ...x, inCrm: Math.min(inCrm.get(x.id) ?? 0, x.dup) })), sync: syncConfigured() };
}

/** The lead's source; "VL…" reads Inbound (as sourceText in src/lib/lead-source.ts). */
const sourceTextL = sql`case when l.lead_source ~* '^[[:space:]]*vl' then 'Inbound' else l.lead_source end`;

/**
 * A batch's numbers that were already in the CRM. The import writes "Appeared again in <file> on <date>" on each
 * such lead in the same transaction as the batch row, so the note's time equals the batch's upload time exactly.
 * (Uploading the same file twice makes two batches with different times, so neither picks up the other's notes.)
 */
const alreadyInCrm = sql`e.type = 'reappeared' and e.at = i.uploaded_at
  and starts_with(e.new_value, 'Appeared again in ' || i.file_name || ' on ')`;

export async function loadImportDuplicates(importId: number) {
  await requireAssigner();
  const [imp] = await db
    .select({ batchNo: imports.batchNo, fileName: imports.fileName, total: imports.rowsTotal, fresh: imports.rowsNew, dup: imports.rowsDuplicate, invalid: imports.rowsInvalid })
    .from(imports)
    .where(eq(imports.id, Number(importId)));
  if (!imp) return null;
  const r = await db.execute<{
    lead_id: number; code: string | null; name: string | null; mobile: string | null; status: string; owner: string | null;
    lead_date: string | null; added: string; reopened: boolean; source: string | null;
  }>(sql`
    select distinct on (l.id) l.id as lead_id, l.sheet_lead_id as code, coalesce(l.consumer_name, l.first_name) as name, l.mobile,
      l.status::text as status, u.name as owner, l.lead_date::text as lead_date, ${sourceTextL} as source,
      to_char(l.created_at at time zone 'Asia/Kolkata', 'DD Mon YYYY') as added,
      exists (select 1 from lead_events r where r.lead_id = l.id and r.type = 'reopened' and r.at between e.at - interval '1 minute' and e.at + interval '30 minutes') as reopened
    from imports i
    join lead_events e on ${alreadyInCrm}
    join ${leads} l on l.id = e.lead_id
    left join users u on u.id = l.owner_id
    where i.id = ${Number(importId)}
    order by l.id`);
  const list = r.rows.map((x) => ({
    leadId: Number(x.lead_id), code: x.code, name: x.name, mobile: x.mobile, status: x.status, owner: x.owner,
    leadDate: x.lead_date, added: x.added, reopened: Boolean(x.reopened), source: x.source,
  }));
  return { ...imp, list, inFile: Math.max(0, imp.dup - list.length) };
}
