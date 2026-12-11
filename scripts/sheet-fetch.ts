// Brings the telecallers' calling data from the Google Sheet "RS Maha Leads" (the master sheet) into the CRM,
// and adds sheet rows the CRM doesn't have yet. See src/lib/gsheet/fetch.ts for the rules.
//
// Run:  npm run sheet:fetch                          dry run: lists every change, writes nothing
//       npm run sheet:fetch -- --apply               writes them
//       npm run sheet:fetch -- <download.xlsx|.csv>  reads a downloaded copy of the tab instead of the live sheet
// The list is also saved to migration-output/ (gitignored: it holds customer data).
import "dotenv/config";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import Papa from "papaparse";
import { eq } from "drizzle-orm";
import { db, users } from "@/db";
import { istDate } from "@/lib/day";
import { sheetConfig, sheetSetupProblem } from "@/lib/gsheet/client";
import { applyFetch, planFetch, statusSummary } from "@/lib/gsheet/fetch";
import { readSheetFile, readSheetLive } from "@/lib/gsheet/rows";

const args = process.argv.slice(2);
const APPLY = args.includes("--apply");
const file = args.find((a) => !a.startsWith("--"));

async function main() {
  let sheet, label;
  if (file) {
    sheet = await readSheetFile(file);
    label = path.basename(file);
  } else {
    const c = sheetConfig();
    if (!c) throw new Error(`${sheetSetupProblem()} (Or give a downloaded .xlsx of the tab.)`);
    sheet = await readSheetLive(c);
    label = `refresh ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}`;
  }
  const plan = await planFetch(sheet);
  const changed = plan.updates.filter((u) => u.changes.length);
  const line = (s = "") => console.log(s);
  line(`${APPLY ? "APPLY" : "DRY RUN (nothing written)"} · ${file ? label : "live Google Sheet"}`);
  line(`Sheet rows ${plan.rows} · matched to CRM leads ${plan.matched} · leads with changes ${changed.length} · new leads ${plan.fresh.length} · kept the CRM's newer call ${plan.keptCrm.length} · not added ${plan.skipped.length} · Lead IDs set ${plan.ids.length}`);
  const byField = new Map<string, number>();
  for (const u of changed) for (const x of u.changes) byField.set(x.field, (byField.get(x.field) ?? 0) + 1);
  if (byField.size) line(`Changes by field: ${[...byField].map(([k, v]) => `${k} ${v}`).join(" · ")}`);
  for (const [k, v] of statusSummary(plan)) line(`  status ${k}: ${v}`);
  for (const u of changed.slice(0, 30)) line(`  row ${u.row} lead #${u.leadId} ${u.mobile}: ${u.changes.map((x) => `${x.field} "${x.from}" → "${x.to}"`).join(" · ")}`);
  if (changed.length > 30) line(`  …and ${changed.length - 30} more (see the report file)`);
  for (const f of plan.fresh.slice(0, 10)) line(`  new: row ${f.row} ${f.mobile} ${f.values.consumerName ?? ""} · ${f.values.status}`);
  for (const k of plan.keptCrm.slice(0, 10)) line(`  kept CRM: row ${k.row} lead #${k.leadId} (CRM call ${k.crmCall}; sheet: ${k.sheet})`);
  for (const s of plan.skipped.slice(0, 10)) line(`  not added: row ${s.row} ${s.mobile}: ${s.reason}`);

  mkdirSync("migration-output", { recursive: true });
  const out = `migration-output/${istDate()}_sheet-fetch-${APPLY ? "applied" : "dry-run"}.csv`;
  writeFileSync(
    out,
    "﻿" +
      Papa.unparse([
        ...changed.flatMap((u) => u.changes.map((x) => ({ row: u.row, lead: u.leadId, mobile: u.mobile, what: x.field, crm: x.from, sheet: x.to }))),
        ...plan.fresh.map((f) => ({ row: f.row, lead: "new", mobile: f.mobile, what: "New lead", crm: "", sheet: `${f.values.consumerName ?? ""} · ${f.values.status}` })),
        ...plan.keptCrm.map((k) => ({ row: k.row, lead: k.leadId, mobile: k.mobile, what: "Kept the CRM's newer call", crm: k.crmCall, sheet: k.sheet })),
        ...plan.skipped.map((s) => ({ row: s.row, lead: "", mobile: s.mobile, what: "Not added", crm: "", sheet: s.reason })),
      ]),
  );
  line(`Report: ${out}`);

  if (APPLY) {
    const [admin] = await db.select({ id: users.id }).from(users).where(eq(users.role, "admin")).limit(1);
    const r = await applyFetch(plan, admin.id, label);
    line(`Written: ${r.updated} leads updated · ${r.added} new leads${r.importId ? ` (import #${r.importId})` : ""}.`);
  }
}
main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => db.$client.end());
