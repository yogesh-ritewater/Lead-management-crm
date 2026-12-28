"use server";

import { requireUser } from "@/lib/dal";
import { repeatCall } from "@/lib/sheet-export/service";
import { countText, recentLeads, type RecentSearch } from "./filter";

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

export async function loadRecentLeads(sp: RecentSearch & { page?: string }) {
  const me = await requireUser("manager", "admin");
  const { from, to, all, tcs, dayList, day, tc, kind, pick: leadsOf, shown } = await recentLeads(sp);
  // Each row of buttons counts with the other filters applied.
  const days = dayList.map((d) => ({ day: d, count: leadsOf(d, kind).length }));
  const allDays = leadsOf(null, kind).length;
  const kinds = (["new", "called", "booked"] as const).map((k) => ({ kind: k, count: leadsOf(day, k).length }));
  const allKinds = leadsOf(day, null).length;
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const page = Math.min(pages, Math.max(1, Number(sp.page) || 1));
  return {
    canAdd: me.canAssign, // admin and Calling Manager, not VO
    canExport: me.role === "admin", // Download Excel: admin only
    head: HEAD,
    from,
    to,
    total: countText(all),
    days,
    allDays,
    kinds,
    allKinds,
    kind,
    tcs,
    day,
    tc,
    count: shown.length,
    shownText: countText(shown),
    page,
    pages,
    rows: shown.slice((page - 1) * PAGE, page * PAGE).map((r) => ({ id: r.id, day: r.day, tags: r.tags, call: r.call, repeat: repeatCall(r.call), cells: pick(r.cells) })),
  };
}
