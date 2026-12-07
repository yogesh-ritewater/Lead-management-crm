// Writes the CRM's calling data into the leads' existing rows of the Google Sheet "RS Maha Leads":
// N Date of Calling, O Telecaller Name, P Pipeline Stage, U Followup Date, V Telecaller Remarks (appended).
//
// Run:  npm run sheet:calls                      dry run: lists every cell it would change, writes nothing
//       npm run sheet:calls -- --apply           writes them
//       npm run sheet:calls -- --since 2026-12-07 [--apply]   only leads called on or after that day
// The list is also saved to migration-output/ (gitignored: it holds customer data).
import "dotenv/config";
import { mkdirSync, writeFileSync } from "node:fs";
import Papa from "papaparse";
import { applyCallUpdates, COLUMN_NAMES, planCallUpdates } from "@/lib/gsheet/calls";
import { sheetConfig, sheetSetupProblem } from "@/lib/gsheet/client";
import { istDate } from "@/lib/day";

const args = process.argv.slice(2);
const APPLY = args.includes("--apply");
const sinceArg = args[args.indexOf("--since") + 1];
const SINCE = args.includes("--since") && /^\d{4}-\d{2}-\d{2}$/.test(sinceArg) ? sinceArg : null;

async function main() {
  const c = sheetConfig();
  if (!c) throw new Error(sheetSetupProblem());
  const plan = await planCallUpdates(c, SINCE);
  console.log(`${APPLY ? "APPLY" : "DRY RUN (nothing written)"} · sheet "${c.tab}" · leads called in the CRM${SINCE ? ` since ${SINCE}` : ""}: ${plan.leads}`);
  console.log(`Cells to change: ${plan.changes.length} on ${new Set(plan.changes.map((x) => x.row)).size} rows · leads skipped: ${plan.skipped.length}`);
  for (const x of plan.changes.slice(0, 40))
    console.log(`  row ${x.row} ${x.col} ${COLUMN_NAMES[x.col]}: "${x.from}" → "${x.to}"`);
  if (plan.changes.length > 40) console.log(`  …and ${plan.changes.length - 40} more (see the report file)`);
  for (const s of plan.skipped.slice(0, 20)) console.log(`  skipped lead #${s.leadId} ${s.mobile}: ${s.reason}`);

  mkdirSync("migration-output", { recursive: true });
  const file = `migration-output/${istDate()}_sheet-calls-${APPLY ? "applied" : "dry-run"}.csv`;
  writeFileSync(
    file,
    Papa.unparse([
      ...plan.changes.map((x) => ({ lead: x.leadId, mobile: x.mobile, row: x.row, column: `${x.col} ${COLUMN_NAMES[x.col]}`, from: x.from, to: x.to, note: "" })),
      ...plan.skipped.map((s) => ({ lead: s.leadId, mobile: s.mobile, row: "", column: "", from: "", to: "", note: `skipped: ${s.reason}` })),
    ]),
  );
  console.log(`Report: ${file}`);

  if (APPLY && plan.changes.length) console.log(`Written: ${await applyCallUpdates(c, plan)} cells.`);
  process.exit(0);
}
main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
