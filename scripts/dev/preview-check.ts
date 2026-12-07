// Dev check (read-only): runs the assignment preview and prints how many leads each person would get.
import "dotenv/config";
import { availability, previewLeads } from "@/lib/assign/service";

async function main() {
  const range = { from: "2026-12-01", to: "2026-12-07" };
  console.time("availability");
  const a = await availability(range);
  console.timeEnd("availability");
  const nagpur = a.districts.find((d) => d.name === "Nagpur")!;
  console.time("preview");
  const p = await previewLeads(
    [
      { userId: 1, count: 4, districtId: nagpur.id },
      { userId: 2, count: 5, districtId: null },
    ],
    range,
  );
  console.timeEnd("preview");
  console.log(JSON.stringify(p.map((l) => ({ u: l.userId, n: l.leads.length, d: [...new Set(l.leads.map((x) => x.district))], dates: [...new Set(l.leads.map((x) => x.leadDate))] }))));
  process.exit(0);
}
main();
