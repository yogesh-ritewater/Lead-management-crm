// One-time fill (11 Dec 2026): give every lead the sheet's own Lead ID ("RS-0397").
//   RS Maha Leads: by sheet row (else by mobile) · Nagpur Leads: by mobile, for leads still without one.
//   Every lead still without an ID then gets the next number (highest RS- number + 1, oldest lead first), and
//   lead_code_seq is set so new leads continue from there.
// Run:  npx tsx --conditions=react-server scripts/fill-lead-ids.ts <RC Lead Tracker download.xlsx> [--apply]
import "dotenv/config";
import { sql } from "drizzle-orm";
import { db, leads } from "@/db";
import { readMobile } from "@/lib/import/normalize";
import { cell, readSheetFile } from "@/lib/gsheet/rows";

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--"));
const APPLY = args.includes("--apply");
if (!file) {
  console.error("Usage: npx tsx --conditions=react-server scripts/fill-lead-ids.ts <tracker.xlsx> [--apply]");
  process.exit(1);
}
const code = (v: string) => (/^RS-\d+$/i.test(v.trim()) ? v.trim().toUpperCase() : null);

async function main() {
  const all = await db.select({ id: leads.id, mobile: leads.mobile, row: leads.sheetRow, repeatOf: leads.repeatOf, cur: leads.sheetLeadId }).from(leads);
  const byRow = new Map(all.filter((l) => l.row != null).map((l) => [l.row!, l]));
  const byMobile = new Map<string, (typeof all)[number]>();
  for (const l of all) if (l.mobile && (!l.repeatOf || !byMobile.has(l.mobile))) byMobile.set(l.mobile, l);

  const give = new Map<number, string>(); // lead → ID
  const taken = new Set<string>();
  const put = (leadId: number, c: string) => {
    if (give.has(leadId) || taken.has(c)) return false;
    give.set(leadId, c);
    taken.add(c);
    return true;
  };
  const stat: Record<string, number> = {};
  const n = (k: string) => (stat[k] = (stat[k] ?? 0) + 1);

  const maha = await readSheetFile(file!, "RS Maha Leads");
  maha.rows.forEach((r, i) => {
    const c = code(cell(r, "id"));
    if (!c) return;
    const m = readMobile(cell(r, "mob")).mobile;
    const L = byRow.get(i + maha.firstRow);
    const hit = L && (!m || !L.mobile || L.mobile === m) ? L : m ? byMobile.get(m) : undefined;
    n(hit ? (put(hit.id, c) ? "RS Maha Leads: given" : "RS Maha Leads: lead already has one") : "RS Maha Leads: no CRM lead");
  });
  const nag = await readSheetFile(file!, "Nagpur Leads");
  for (const r of nag.rows) {
    const c = code(cell(r, "id"));
    if (!c) continue;
    const m = readMobile(cell(r, "mob")).mobile;
    const L = m ? byMobile.get(m) : undefined;
    n(L ? (put(L.id, c) ? "Nagpur Leads: given" : "Nagpur Leads: lead or ID already done") : "Nagpur Leads: no CRM lead");
  }
  const rest = all.filter((l) => !give.has(l.id)).length;
  const max = Math.max(0, ...[...taken].map((c) => Number(c.slice(3))));
  console.log(APPLY ? "APPLY" : "DRY RUN (nothing written)");
  console.log(stat);
  console.log(`Sheet IDs given: ${give.size} · leads without one, numbered RS-${max + 1} onward: ${rest} · new leads then start after that`);

  if (!APPLY) return;
  await db.transaction(async (tx) => {
    await tx.execute(sql`update leads set sheet_lead_id = null`);
    const pairs = [...give];
    for (let i = 0; i < pairs.length; i += 5000) {
      const part = pairs.slice(i, i + 5000);
      const json = JSON.stringify(part.map(([id, c]) => ({ id, c })));
      await tx.execute(sql`update leads l set sheet_lead_id = v.c from jsonb_to_recordset(${json}::jsonb) as v(id int, c text) where l.id = v.id`);
    }
    await tx.execute(sql`update leads l set sheet_lead_id = 'RS-' || (${max} + v.k) from (select id, row_number() over (order by id) k from leads where sheet_lead_id is null) v where l.id = v.id`);
    await tx.execute(sql`select setval('lead_code_seq', (select max(substring(sheet_lead_id from '^RS-(\\d+)$')::bigint) from leads))`);
  });
  const [s] = (await db.execute(sql`select count(*) filter (where sheet_lead_id is null)::int empty, count(distinct sheet_lead_id)::int ids, (select last_value from lead_code_seq)::int last from leads`)).rows as { empty: number; ids: number; last: number }[];
  console.log(`Done · leads without an ID: ${s.empty} · distinct IDs: ${s.ids} · next new lead gets RS-${s.last + 1}`);
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
