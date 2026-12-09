// One-time fix (9 Dec 2026): give the leads migrated from "All_Leads_Deduplicated_09Dec2026.xlsx" their row number
// in the live "RS Maha Leads" tab, so the sheet refresh (npm run sheet:fetch) matches the right lead.
//
// That file merged several tabs, so its row numbers aren't rows of the live tab. A lead whose mobile is on the live
// tab gets that row. Every other one (only in Lost leads, Before Sept 2026 …) gets 1,000,000 + its old number:
// still unique and in the same order, but out of the live tab's range, so a sheet row can never match it by row.
//
// Run:  npx tsx --conditions=react-server scripts/remap-sheet-rows.ts <tracker download.xlsx> [--apply]
import "dotenv/config";
import { and, desc, eq, gte, inArray, like, lt, sql } from "drizzle-orm";
import { db, imports, leads } from "@/db";
import { readMobile } from "@/lib/import/normalize";
import { cell, readSheetFile } from "@/lib/gsheet/rows";

export const OTHER_TAB = 1_000_000;
const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--"));
const APPLY = args.includes("--apply");
if (!file) {
  console.error("Usage: npx tsx --conditions=react-server scripts/remap-sheet-rows.ts <tracker download.xlsx> [--apply]");
  process.exit(1);
}

async function main() {
  const [imp] = await db.select({ id: imports.id }).from(imports).where(and(eq(imports.source, "Sheet migration"), like(imports.fileName, "%Deduplicated%"))).orderBy(desc(imports.id)).limit(1);
  if (!imp) throw new Error("No sheet migration from the de-duplicated file found.");

  // Live tab: mobile → its rows, top to bottom.
  const sheet = await readSheetFile(file!);
  const rowsOf = new Map<string, number[]>();
  sheet.rows.forEach((r, i) => {
    const m = readMobile(cell(r, "mob")).mobile;
    if (m) rowsOf.set(m, [...(rowsOf.get(m) ?? []), i + sheet.firstRow]);
  });

  const mine = await db.select({ id: leads.id, mobile: leads.mobile, row: leads.sheetRow, repeatOf: leads.repeatOf }).from(leads).where(eq(leads.importId, imp.id));
  // Rows already held by leads that didn't come from this file (the refresh gave them a row): leave those alone.
  const heldElsewhere = new Set(
    (await db.select({ row: leads.sheetRow }).from(leads).where(and(sql`${leads.importId} is distinct from ${imp.id}`, lt(leads.sheetRow, OTHER_TAB)))).map((x) => x.row),
  );
  const taken = new Set<number>(heldElsewhere as Set<number>);
  const plan = new Map<number, number>();
  // First leads before repeats, so the first lead of a number gets its first row.
  for (const L of [...mine].sort((a, b) => Number(!!a.repeatOf) - Number(!!b.repeatOf) || (a.row ?? 0) - (b.row ?? 0))) {
    const live = (L.mobile && rowsOf.get(L.mobile)?.find((r) => !taken.has(r))) || null;
    if (live) {
      taken.add(live);
      plan.set(L.id, live);
    } else plan.set(L.id, OTHER_TAB + (L.row! % OTHER_TAB));
  }
  const onLive = [...plan.values()].filter((r) => r < OTHER_TAB).length;
  console.log(`${APPLY ? "APPLY" : "DRY RUN (nothing written)"} · live tab rows ${sheet.rows.length} · numbers on it ${rowsOf.size}`);
  console.log(`Migrated leads ${mine.length}: on the live tab ${onLive} · only in other tabs ${mine.length - onLive}`);
  if (!APPLY) return;

  await db.transaction(async (tx) => {
    // Two steps, so no row number is ever held twice in between (the column is unique).
    await tx.update(leads).set({ sheetRow: sql`-${leads.id}` }).where(eq(leads.importId, imp.id));
    const list = [...plan.entries()];
    for (let i = 0; i < list.length; i += 2000) {
      const part = list.slice(i, i + 2000);
      await tx.execute(sql`update leads set sheet_row = v.r from (values ${sql.join(part.map(([id, r]) => sql`(${id}::int, ${r}::int)`), sql`, `)}) as v(id, r) where leads.id = v.id`);
    }
  });
  const check = await db.$count(leads, and(eq(leads.importId, imp.id), gte(leads.sheetRow, 0)));
  console.log(`Written. Migrated leads with a row: ${check} of ${mine.length}`);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
