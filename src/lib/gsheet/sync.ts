// Google Sheet sync: each import batch's new leads are appended to "RS Maha Leads" (columns A:M),
// so the sheet keeps holding every lead. Numbers already in the sheet's MOBILE column are not added again,
// and a batch is claimed before writing, so two clicks at once can't append it twice.
import "server-only";
import { and, asc, eq, isNull, lt, or, sql } from "drizzle-orm";
import { db, districts, imports, leadEvents, leads } from "@/db";
import { readMobile } from "@/lib/import/normalize";
import { appendRows, readColumn, SheetError, sheetConfig } from "./client";

export type SyncResult =
  | { ok: true; batchNo: string; written: number; alreadyInSheet: number; rows: string }
  | { ok: false; batchNo: string; error: string };

/** A batch whose sync started this long ago and never finished is free to try again. */
const STALE_MINUTES = 10;

const dmy = (d: string | null) => (d ? d.split("-").reverse().join("-") : "");
const num = (v: string | null) => (v == null || v === "" ? "" : Number.isFinite(Number(v)) ? Number(v) : v);

/** Numbers found in a MOBILE cell ("98xxxxxxxx / 97xxxxxxxx" gives both). */
function numbersIn(cell: string): string[] {
  const m = readMobile(cell);
  return m.mobile ? [m.mobile, ...m.others] : [];
}

export const syncConfigured = () => sheetConfig() != null;

export async function syncImport(importId: number, userId: number | null): Promise<SyncResult> {
  const c = sheetConfig();
  const [imp] = await db.select({ batchNo: imports.batchNo }).from(imports).where(eq(imports.id, importId));
  if (!imp) return { ok: false, batchNo: "?", error: "Batch not found." };
  if (!c) return { ok: false, batchNo: imp.batchNo, error: "Google Sheet sync is not set up (see GOOGLE_* in .env)." };

  // Claim the batch: only one sync runs for it, and a finished batch is never written again.
  const claimed = await db
    .update(imports)
    .set({ sheetSyncStartedAt: new Date() })
    .where(
      and(
        eq(imports.id, importId),
        isNull(imports.sheetSyncedAt),
        or(isNull(imports.sheetSyncStartedAt), lt(imports.sheetSyncStartedAt, sql`now() - make_interval(mins => ${STALE_MINUTES})`)),
      ),
    )
    .returning({ id: imports.id });
  if (!claimed.length) return { ok: false, batchNo: imp.batchNo, error: "Already in the sheet, or a sync for it is running." };

  try {
    const rows = await db
      .select({
        id: leads.id, leadDate: leads.leadDate, source: leads.leadSource, priority: leads.priority, wa: leads.waStatus,
        name: leads.consumerName, consumerNo: leads.electricityConsumerNo, first: leads.firstName, mobile: leads.mobile,
        mobileRaw: leads.mobileRaw, others: leads.otherMobiles, district: districts.name, districtRaw: leads.districtRaw,
        address: leads.address, units: leads.units, bill: leads.billAmount,
      })
      .from(leads)
      .leftJoin(districts, eq(districts.id, leads.districtId))
      .where(eq(leads.importId, importId))
      .orderBy(asc(leads.leadDate), asc(leads.id));

    const inSheet = new Set((await readColumn(c, "I")).flatMap(numbersIn));
    const toWrite = rows.filter((r) => !r.mobile || !inSheet.has(r.mobile));
    const alreadyInSheet = rows.length - toWrite.length;

    let rowsText = "nothing new: all already in the sheet";
    if (toWrite.length) {
      const values = toWrite.map((r) => [
        "", dmy(r.leadDate), r.source ?? "", r.priority ?? "", r.wa ?? "", r.name ?? "", r.consumerNo ?? "", r.first ?? "",
        r.mobile ? [r.mobile, ...(r.others ? r.others.split(/,\s*/) : [])].join(" / ") : (r.mobileRaw ?? ""),
        r.district ?? r.districtRaw ?? "", r.address ?? "", num(r.units), num(r.bill),
      ]);
      const { first, last } = await appendRows(c, values);
      rowsText = first === last ? `row ${first}` : `rows ${first}–${last}`;
      const at = new Date();
      for (let i = 0; i < toWrite.length; i += 1000)
        await db.insert(leadEvents).values(
          toWrite.slice(i, i + 1000).map((r, j) => ({
            leadId: r.id,
            userId,
            at,
            type: "edited" as const,
            newValue: `Added to the Google Sheet "${c.tab}", row ${first + i + j}`,
          })),
        );
    }
    await db
      .update(imports)
      .set({ sheetSyncedAt: new Date(), sheetSyncStartedAt: null, sheetRows: rowsText })
      .where(eq(imports.id, importId));
    return { ok: true, batchNo: imp.batchNo, written: toWrite.length, alreadyInSheet, rows: rowsText };
  } catch (e) {
    const error = e instanceof SheetError ? e.message : `Sync failed: ${e instanceof Error ? e.message : String(e)}`;
    await db.update(imports).set({ sheetSyncStartedAt: null, sheetRows: `Failed: ${error}`.slice(0, 500) }).where(eq(imports.id, importId));
    return { ok: false, batchNo: imp.batchNo, error };
  }
}

/** Every batch not yet in the sheet, oldest first (the "Sync all" button and the nightly job). */
export async function syncPending(userId: number | null): Promise<SyncResult[]> {
  if (!syncConfigured()) return [];
  const pending = await db.select({ id: imports.id }).from(imports).where(isNull(imports.sheetSyncedAt)).orderBy(asc(imports.id));
  const out: SyncResult[] = [];
  for (const p of pending) out.push(await syncImport(p.id, userId));
  return out;
}
