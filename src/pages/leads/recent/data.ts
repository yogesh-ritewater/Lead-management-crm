"use server";

import { requireUser } from "@/lib/dal";
import { istDate } from "@/lib/day";
import { recentTrackerRows, type Activity } from "@/lib/sheet-export/service";
import { inState } from "@/lib/state";

const DAYS = 5;
const PAGE = 100;

/** The few columns the page shows, taken from the tracker row (RS Maha Leads A–W). */
const HEAD = ["Lead ID", "Name", "Telecaller", "Mobile", "District", "Source", "Stage", "Called on", "Appointment", "Remarks"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "17-12-2026" or "17-Dec-2026" → "17 Dec". */
const short = (v: string | number | undefined) => {
  const t = String(v ?? "");
  const m = t.match(/^(\d{2})-(\d{2}|[A-Za-z]{3})-\d{4}$/);
  return m ? `${m[1]} ${/\d/.test(m[2]) ? MON[Number(m[2]) - 1] : m[2]}` : t;
};
const pick = (c: (string | number)[]) => [
  c[0],
  c[5] || c[7], // consumer name, else first name
  c[14], // telecaller, next to the name (where the sheet has the empty consumer number)
  c[8],
  c[9],
  c[2],
  c[15],
  short(c[13]),
  [short(c[17] || c[18]), c[19]].filter(Boolean).join(" · "), // survey (or rescheduled) date · visit time
  c[21],
].map((v) => String(v ?? ""));

const shift = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export async function loadRecentLeads(sp: { day?: string; tc?: string; kind?: string; page?: string }) {
  const me = await requireUser("manager", "admin");
  const to = istDate();
  const from = shift(to, -(DAYS - 1));
  const all = await recentTrackerRows(from, to, await inState());

  const tcOf = (r: (typeof all)[number]) => String(r.cells[14] || "—");
  const tcs = [...new Set(all.map(tcOf))].sort((a, b) => a.localeCompare(b));
  const dayList = Array.from({ length: DAYS }, (_, i) => shift(to, -i));
  const day = dayList.includes(sp.day ?? "") ? sp.day! : null;
  const tc = sp.tc && tcs.includes(sp.tc) ? sp.tc : null;
  const kind = (["new", "called", "booked"] as const).find((k) => k === sp.kind) ?? null;
  const okDay = (r: (typeof all)[number]) => !day || r.day === day;
  const okTc = (r: (typeof all)[number]) => !tc || tcOf(r) === tc;
  const okKind = (r: (typeof all)[number], k: Activity | null) => !k || r.tags.includes(k);
  // Each row of buttons counts with the other filters applied.
  const days = dayList.map((d) => ({ day: d, count: all.filter((r) => r.day === d && okTc(r) && okKind(r, kind)).length }));
  const allDays = all.filter((r) => okTc(r) && okKind(r, kind)).length;
  const kinds = (["new", "called", "booked"] as const).map((k) => ({ kind: k, count: all.filter((r) => okDay(r) && okTc(r) && okKind(r, k)).length }));
  const allKinds = all.filter((r) => okDay(r) && okTc(r)).length;
  const shown = all.filter((r) => okDay(r) && okTc(r) && okKind(r, kind));
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const page = Math.min(pages, Math.max(1, Number(sp.page) || 1));
  return {
    canAdd: me.canAssign, // admin and Calling Manager, not VO
    head: HEAD,
    from,
    to,
    total: all.length,
    days,
    allDays,
    kinds,
    allKinds,
    kind,
    tcs,
    day,
    tc,
    count: shown.length,
    page,
    pages,
    rows: shown.slice((page - 1) * PAGE, page * PAGE).map((r) => ({ id: r.id, day: r.day, tags: r.tags, cells: pick(r.cells) })),
  };
}
