// Dev check (read-only): the dashboard's telecaller table and calls against target.
import "dotenv/config";
import { telecallerTable, targetHistory, todayFigures } from "@/lib/dashboard/service";
import { istDate } from "@/lib/day";
async function main() {
  const today = istDate();
  console.time("telecallerTable");
  console.table(await telecallerTable("2026-05-01", today, today));
  console.timeEnd("telecallerTable");
  console.time("targetHistory");
  const t = await targetHistory(today);
  console.timeEnd("targetHistory");
  console.log(t.days.join(" "));
  for (const r of t.rows) console.log(r.name.padEnd(10), r.cells.map((c) => String(c.calls).padStart(4)).join(" "));
  console.log(await todayFigures(today));
  process.exit(0);
}
main();
