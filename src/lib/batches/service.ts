// Calling batches sent to Raya / VL / Interakt, their platform reports, and contacts used per district (spec 4.6, file 7B).
import { districtOptions as stateDistricts, inState } from "@/lib/state";
import "server-only";
import { asc, desc, eq, sql } from "drizzle-orm";
import { batchContacts, batchReports, batches, db, districts, users } from "@/db";
import { districtKey, mobileProblem, normalizeMobile, parseAmount, text } from "@/lib/import/normalize";
import { ImportFileError, readLeadFile } from "@/lib/import/read-file";

export const PLATFORMS = ["Raya", "VL", "Interakt"] as const;

export class BatchError extends Error {}

/**
 * Gives leads that came from a batch their batch_id: a lead whose mobile is in a batch file.
 * When a number was in several batches, the latest batch sent wins. Only fills leads that have none yet.
 */
export async function linkLeadsToBatches(): Promise<number> {
  const r = await db.execute(sql`
    update leads l set batch_id = b.batch_id
    from (
      select distinct on (bc.mobile) bc.mobile, bc.batch_id
      from batch_contacts bc join batches b on b.id = bc.batch_id
      order by bc.mobile, b.sent_on desc nulls last, b.id desc
    ) b
    where l.batch_id is null and l.mobile = b.mobile`);
  return r.rowCount ?? 0;
}

export type NewBatch = { districtId: number | null; platform: string; sentOn: string; notes: string | null; file: File };

export async function createBatch(input: NewBatch, userId: number) {
  if (!PLATFORMS.includes(input.platform as (typeof PLATFORMS)[number])) throw new BatchError("Choose a platform.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.sentOn)) throw new BatchError("Choose the date the batch was sent.");

  let read;
  try {
    read = await readLeadFile(input.file);
  } catch (e) {
    if (e instanceof ImportFileError) throw new BatchError(e.message);
    throw e;
  }

  // Clean numbers; keep one row per mobile.
  const contacts = new Map<string, { mobile: string; consumerName: string | null; units: string | null; billAmt: string | null }>();
  const tiers = new Map<string, number>();
  const fileDistricts = new Map<string, number>();
  let invalid = 0;
  for (const { values: v } of read.rows) {
    const mobile = normalizeMobile(v.mobile);
    if (mobileProblem(mobile)) {
      invalid++;
      continue;
    }
    if (contacts.has(mobile)) continue;
    contacts.set(mobile, {
      mobile,
      consumerName: text(v.consumerName) ?? text(v.firstName),
      units: parseAmount(v.units),
      billAmt: parseAmount(v.billAmount),
    });
    const tier = text(v.tier);
    if (tier) tiers.set(tier, (tiers.get(tier) ?? 0) + 1);
    const d = text(v.district);
    if (d) fileDistricts.set(d, (fileDistricts.get(d) ?? 0) + 1);
  }
  if (!contacts.size) throw new BatchError("No valid mobile numbers found in this file.");

  // District: the one chosen, else the one the file names most often.
  let districtId = input.districtId;
  if (!districtId && fileDistricts.size) {
    const top = [...fileDistricts.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const all = await db.select({ id: districts.id, name: districts.name, aliases: districts.aliases }).from(districts).where(await inState(districts.stateId));
    const key = districtKey(top);
    districtId = all.find((d) => districtKey(d.name) === key || d.aliases.some((a) => districtKey(a) === key))?.id ?? null;
  }

  const tierMix = [...tiers.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([t, c]) => `${t}: ${c}`)
    .join(", ");

  const id = await db.transaction(async (tx) => {
    const [b] = await tx
      .insert(batches)
      .values({
        districtId,
        platform: input.platform,
        size: contacts.size,
        tierMix: tierMix || null,
        sentOn: input.sentOn,
        fileName: input.file.name,
        notes: input.notes,
        createdBy: userId,
      })
      .returning({ id: batches.id });
    const rows = [...contacts.values()];
    for (let i = 0; i < rows.length; i += 2000)
      await tx.insert(batchContacts).values(rows.slice(i, i + 2000).map((r) => ({ ...r, batchId: b.id })));
    return b.id;
  });
  const linked = await linkLeadsToBatches();
  return { id, size: contacts.size, invalid, linked };
}

const leadsOf = sql<number>`(select count(*) from leads l where l.batch_id = ${batches.id})`.mapWith(Number);
const apptsOf = sql<number>`(select count(distinct a.lead_id) from appointments a join leads l on l.id = a.lead_id
  where l.batch_id = ${batches.id} and a.status <> 'cancelled')`.mapWith(Number);
const reportsOf = sql<number>`(select count(*) from batch_reports r where r.batch_id = ${batches.id})`.mapWith(Number);

const batchCols = {
  id: batches.id,
  district: districts.name,
  platform: batches.platform,
  size: batches.size,
  tierMix: batches.tierMix,
  sentOn: batches.sentOn,
  fileName: batches.fileName,
  notes: batches.notes,
  createdBy: users.name,
  leads: leadsOf,
  appointments: apptsOf,
  reports: reportsOf,
};

export async function listBatches() {
  return db
    .select(batchCols)
    .from(batches)
    .leftJoin(districts, eq(districts.id, batches.districtId))
    .leftJoin(users, eq(users.id, batches.createdBy))
    .where(await inState(districts.stateId))
    .orderBy(desc(batches.sentOn), desc(batches.id))
    .limit(500);
}

export type BatchRow = Awaited<ReturnType<typeof listBatches>>[number];

export async function getBatch(id: number) {
  const [b] = await db
    .select(batchCols)
    .from(batches)
    .leftJoin(districts, eq(districts.id, batches.districtId))
    .leftJoin(users, eq(users.id, batches.createdBy))
    .where(eq(batches.id, id));
  if (!b) return null;
  const reports = await db
    .select({
      id: batchReports.id,
      receivedOn: batchReports.receivedOn,
      fileName: batchReports.fileName,
      reached: batchReports.reached,
      leadsReported: batchReports.leadsReported,
      notes: batchReports.notes,
      by: users.name,
    })
    .from(batchReports)
    .leftJoin(users, eq(users.id, batchReports.addedBy))
    .where(eq(batchReports.batchId, id))
    .orderBy(desc(batchReports.receivedOn), desc(batchReports.id));
  return { ...b, reportList: reports };
}

export type NewReport = {
  batchId: number;
  receivedOn: string;
  fileName: string | null;
  reached: number | null;
  leadsReported: number | null;
  notes: string | null;
};

export async function addReport(r: NewReport, userId: number) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.receivedOn)) throw new BatchError("Choose the date the report was received.");
  for (const v of [r.reached, r.leadsReported])
    if (v != null && (!Number.isInteger(v) || v < 0)) throw new BatchError("Counts must be whole numbers.");
  await db.insert(batchReports).values({ ...r, addedBy: userId });
}

// Drizzle leaves column names unqualified when a query reads one table, so subqueries name "districts"."id" in full.
/** Contacts used so far per district, and what is left of the master consumer data (spec 4.6). */
export async function districtUsage() {
  return db
    .select({
      id: districts.id,
      name: districts.name,
      master: districts.masterContacts,
      batches: sql<number>`(select count(*) from batches b where b.district_id = "districts"."id")`.mapWith(Number),
      used: sql<number>`(select count(distinct bc.mobile) from batch_contacts bc join batches b on b.id = bc.batch_id
        where b.district_id = "districts"."id")`.mapWith(Number),
    })
    .from(districts)
    .where(await inState(districts.stateId))
    .orderBy(asc(districts.name));
}

export async function setMasterContacts(districtId: number, value: number | null) {
  if (value != null && (!Number.isInteger(value) || value < 0)) throw new BatchError("Enter a whole number.");
  await db.update(districts).set({ masterContacts: value }).where(eq(districts.id, districtId));
}

/** The chosen state's districts (every state's when none is chosen). */
export async function districtOptions() {
  return stateDistricts();
}
