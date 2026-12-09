// Reads an .xlsx with the importer's reader and prints what it found. Run: npx tsx scripts/dev/read-file-check.ts <file>
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { readLeadFile } from "../../src/lib/import/read-file";

(async () => {
  const p = process.argv[2];
  const f = new File([readFileSync(p)], basename(p));
  const r = await readLeadFile(f);
  console.log(r.kind, r.rows.length, "rows");
  console.log(r.rows.slice(0, 2));
})().catch((e) => { console.error("ERR", e.message); process.exit(1); });
