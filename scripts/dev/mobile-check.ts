// Dev check: how the mobile reader handles a sheet copy (counts only, no numbers printed).
// Run: npx tsx scripts/dev/mobile-check.ts <sheet.json>
import { readFileSync } from "node:fs";
import { mobileProblem, normalizeMobile, readMobile } from "@/lib/import/normalize";

const rows: unknown[][] = JSON.parse(readFileSync(process.argv[2], "utf8"));
const c: Record<string, number> = {};
const add = (k: string) => (c[k] = (c[k] ?? 0) + 1);
for (const r of rows) {
  if (!r.some((x) => String(x ?? "").trim())) continue;
  const old = !mobileProblem(normalizeMobile(r[8]));
  const m = readMobile(r[8]);
  if (old) add(m.mobile === normalizeMobile(r[8]) ? "valid before, same now" : "valid before, CHANGED");
  else if (m.mobile) add(`recovered${m.others.length ? " (+ other number)" : ""}`);
  else add(`kept, needs fixing: ${m.problem}`);
}
console.log(c);
