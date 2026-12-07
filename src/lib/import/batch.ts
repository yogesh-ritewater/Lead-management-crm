// Batch number for an import: "B-" + DDMMYYYY + "-" + the day's count, e.g. B-07122026-01 (spec: one batch per import).
import { sql } from "drizzle-orm";
import { imports } from "@/db";
import { istDate } from "@/lib/day";

type Tx = { execute: (q: ReturnType<typeof sql>) => Promise<{ rows: unknown[] }> };

/** Call inside the transaction that inserts the import: a lock makes two imports at once get different numbers. */
export async function nextBatch(tx: Tx, at: Date = new Date()) {
  const day = istDate(at);
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('import_batch_no'))`);
  const { rows } = await tx.execute(sql`select count(*)::int as n from ${imports} where batch_date = ${day}`);
  const n = (rows[0] as { n: number }).n + 1;
  return { batchNo: `B-${day.slice(8, 10)}${day.slice(5, 7)}${day.slice(0, 4)}-${String(n).padStart(2, "0")}`, batchDate: day };
}
