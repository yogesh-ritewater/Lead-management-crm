"use server";

import { requireUser } from "@/lib/dal";
import { istDate } from "@/lib/day";
import { calledTrackerRows, TRACKER_HEAD } from "@/lib/sheet-export/service";
import { inState } from "@/lib/state";

const DAYS = 5;
const PAGE = 100;

const shift = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export async function loadRecentLeads(sp: { day?: string; tc?: string; page?: string }) {
  const me = await requireUser("manager", "admin");
  const to = istDate();
  const from = shift(to, -(DAYS - 1));
  const all = await calledTrackerRows(from, to, await inState());

  const days = Array.from({ length: DAYS }, (_, i) => shift(to, -i)).map((d) => ({ day: d, count: all.filter((r) => r.day === d).length }));
  const tcs = [...new Set(all.map((r) => String(r.cells[14] || "—")))].sort((a, b) => a.localeCompare(b));
  const day = days.some((d) => d.day === sp.day) ? sp.day! : null;
  const tc = sp.tc && tcs.includes(sp.tc) ? sp.tc : null;
  const shown = all.filter((r) => (!day || r.day === day) && (!tc || String(r.cells[14] || "—") === tc));
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const page = Math.min(pages, Math.max(1, Number(sp.page) || 1));
  return {
    canAdd: me.role === "admin",
    head: TRACKER_HEAD,
    from,
    to,
    total: all.length,
    days,
    tcs,
    day,
    tc,
    count: shown.length,
    page,
    pages,
    rows: shown.slice((page - 1) * PAGE, page * PAGE).map((r) => ({ id: r.id, cells: r.cells })),
  };
}
