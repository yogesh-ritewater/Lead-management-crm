// Leads page: the leads of the last 5 days that match the buttons on screen. Used by the page and by Download Excel.
import { istDate } from "@/lib/day";
import { recentTrackerRows, type Activity } from "@/lib/sheet-export/service";
import { inState } from "@/lib/state";

const DAYS = 5;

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
  type Row = (typeof all)[number];

  const tcOf = (r: Row) => String(r.cells[14] || "—");
  const tcs = [...new Set(all.map(tcOf))].sort((a, b) => a.localeCompare(b));
  const dayList = Array.from({ length: DAYS }, (_, i) => shift(to, -i));
  const day = dayList.includes(sp.day ?? "") ? sp.day! : null;
  const tc = sp.tc && tcs.includes(sp.tc) ? sp.tc : null;
  const kind = (["new", "called", "booked"] as const).find((k) => k === sp.kind) ?? null;
  const okDay = (r: Row) => !day || r.day === day;
  const okTc = (r: Row) => !tc || tcOf(r) === tc;
  const okKind = (r: Row, k: Activity | null) => !k || r.tags.includes(k);
  const shown = all.filter((r) => okDay(r) && okTc(r) && okKind(r, kind));
  return { from, to, all, tcs, dayList, day, tc, kind, okDay, okTc, okKind, shown };
}
