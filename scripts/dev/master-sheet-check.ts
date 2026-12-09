// Builds a master sheet from raw export files without the web page.
// Run: npx tsx --conditions=react-server scripts/dev/master-sheet-check.ts <file> [<file>…]
// Writes migration-output/master-sheet-check.xlsx (gitignored: customer data).
import { stateIdByCode } from "@/lib/state";
import "dotenv/config";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { analyzeFile } from "@/lib/import/service";
import { buildMasterSheet, masterSheetXlsx } from "@/lib/master-sheet/service";

async function main() {
  const files = process.argv.slice(2).map((p) => new File([readFileSync(p)], path.basename(p)));
  const m = await buildMasterSheet(files, "");
  for (const f of m.files) console.log(`${f.file}\n  ${f.label} · rows ${f.total} · leads ${f.leads} · no number ${f.problems} · skipped ${JSON.stringify(f.skipped)}${f.warning ? `
  WARNING ${f.warning}` : ""}`);
  console.log(`New leads ${m.fresh.length} · already in CRM ${m.inCrm.length} · unreadable ${m.unreadable.length} · merged repeats ${m.repeated}`);
  const by = new Map<string, number>();
  for (const r of m.fresh) by.set(r.leadSource, (by.get(r.leadSource) ?? 0) + 1);
  console.log("New by source", Object.fromEntries(by));
  for (const r of m.fresh.filter((x) => x.leadSource === "Inbound").slice(0, 3)) console.log(" ", JSON.stringify(r));
  const xlsx = await masterSheetXlsx(m);
  writeFileSync("migration-output/master-sheet-check.xlsx", xlsx);
  // Round trip: the file as Import leads would read it (nothing is saved).
  const a = await analyzeFile(new File([new Uint8Array(xlsx)], "master.xlsx"), null, await stateIdByCode("MH"));
  console.log(`Import check: rows ${a.totalRows} · new ${a.fresh.length} · duplicates ${a.duplicates.length} · invalid ${a.invalid.length} · unknown districts ${a.unknownDistricts.map((d) => d.spelling + " " + d.count).join(", ")}`);
  console.log("  first:", JSON.stringify(a.fresh[0]));
  process.exit(0);
}
main();
