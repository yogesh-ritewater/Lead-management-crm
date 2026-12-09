// Dev check: My queue outcome tabs and All my leads tabs for one telecaller (default Naina, id 3).
import "dotenv/config";
import { getAllMine, getQueue } from "@/lib/queue/service";
import { istDate } from "@/lib/day";
(async () => {
  const uid = Number(process.argv[2] ?? 3);
  const q = await getQueue(uid, istDate());
  console.log("My queue tabs:", q.tabs.map((t) => `${t.label} ${t.leads.length}`).join(" | "), "| done", q.done.length);
  const touched = new Set([...q.done, ...q.sections.savedNotDone].map((l) => l.id));
  const inTabs = q.tabs.reduce((n, t) => n + t.leads.length, 0);
  console.log("called today", touched.size, "in a tab", inTabs);
  for (const t of q.tabs) console.log(" ", t.key, t.leads.slice(0, 4).map((l) => `${l.stage ?? "(blank)"}/${l.remarks ?? "-"}`).join(", "));
  const a = await getAllMine(uid, "all", "", { by: "lead", from: null, to: null }, 1);
  console.log("All my leads:", a.counts);
  process.exit(0);
})();
