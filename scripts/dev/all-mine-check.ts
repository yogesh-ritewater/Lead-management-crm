// Dev check for "All my leads": tab counts, date filters, search and paging for one telecaller.
import "dotenv/config";
import { getAllMine } from "@/lib/queue/service";
(async () => {
  const uid = Number(process.argv[2] ?? 5);
  const none = { by: "lead" as const, from: null, to: null };
  const a = await getAllMine(uid, "all", "", none, 1);
  console.log("all counts", a.counts, "page rows", a.leads.length);
  const sum = a.counts.switched + a.counts.again + a.counts.appt + a.counts.lost;
  console.log("tabs add up to", sum, "(rest are never-called New leads)");
  for (const t of ["switched", "again", "appt", "lost", "done"] as const) {
    const r = await getAllMine(uid, t, "", none, 1);
    console.log(t, "count", r.counts[t], "first rows", r.leads.slice(0, 2).map((l) => `${l.status}/${l.lastOutcome ?? "-"}`).join(", "));
  }
  const c = await getAllMine(uid, "all", "", { by: "called", from: "2026-12-07", to: "2026-12-07" }, 1);
  console.log("last called 07 Dec:", c.counts.all);
  const l = await getAllMine(uid, "all", "", { by: "lead", from: "2026-12-01", to: "2026-12-08" }, 1);
  console.log("lead date 01-08 Dec:", l.counts.all, "sample", l.leads.slice(0, 1).map((x) => x.name));
  const s = await getAllMine(uid, "all", "nagpur", none, 1);
  console.log("search nagpur:", s.counts.all);
  const p2 = await getAllMine(uid, "all", "", none, 2);
  console.log("page 2 rows", p2.leads.length, "no overlap", !p2.leads.some((x) => a.leads.some((y) => y.id === x.id)));
  process.exit(0);
})();
