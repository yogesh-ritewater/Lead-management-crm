// Leads page: the leads of the last 5 days that match the buttons on screen. Used by the page and by Download Excel.
import { istDate } from "@/lib/day";
import { recentTrackerRows, type Activity, type DayRow } from "@/lib/sheet-export/service";
import { inState } from "@/lib/state";

const DAYS = 5;
const ORDER: Activity[] = ["new", "called", "booked"];

export type RecentSearch = { day?: string; tc?: string; kind?: string };

const shift = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export async function recentLeads(sp: RecentSearch) {
  const to = istDate();
  const from = shift(to, -(DAYS - 1));
  const all = await recentTrackerRows(from, to, await inState());

  const tcs = [...new Set(all.map((r) => r.tc))].sort((a, b) => a.localeCompare(b));
  const dayList = Array.from({ length: DAYS }, (_, i) => shift(to, -i));
  const day = dayList.includes(sp.day ?? "") ? sp.day! : null;
  const tc = sp.tc && tcs.includes(sp.tc) ? sp.tc : null;
  const kind = (["new", "called", "booked"] as const).find((k) => k === sp.kind) ?? null;

  /**
   * The leads that match, latest first. One day: as they were on that day. All 5 days: each lead once, on its latest
   * matching day, with everything that happened to it in its badge.
   */
  const pick = (d: string | null, k: Activity | null): DayRow[] => {
    const hit = all.filter((r) => (!d || r.day === d) && (!tc || r.tc === tc) && (!k || r.tags.includes(k)));
    if (d) return hit;
    const once = new Map<number, DayRow>();
    for (const r of hit) {
      const seen = once.get(r.id);
      once.set(r.id, seen ? { ...seen, tags: ORDER.filter((t) => seen.tags.includes(t) || r.tags.includes(t)) } : r);
    }
    return [...once.values()];
  };
  return { from, to, total: new Set(all.map((r) => r.id)).size, tcs, dayList, day, tc, kind, pick, shown: pick(day, kind) };
}
