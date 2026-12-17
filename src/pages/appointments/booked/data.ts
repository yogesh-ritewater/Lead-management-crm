"use server";

import { bookedBetween, isDay, taskRow } from "@/lib/appointments/booked";
import { requireUser } from "@/lib/dal";
import { istDate } from "@/lib/day";

const DAYS = 5;
const shift = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/**
 * The Appointments page: "Booked today", or "Last 5 days" (today and the 4 days before), which can be narrowed
 * to one of those days.
 */
export async function loadBookedPage(sp: { tab?: string; day?: string }) {
  await requireUser("manager", "admin");
  const today = istDate();
  const from5 = shift(today, -(DAYS - 1));
  const recent = sp.tab === "recent";
  const day = recent && isDay(sp.day) && sp.day! >= from5 ? sp.day! : null;
  const all = await bookedBetween(from5, today);
  const dayOf = (at: Date) => istDate(new Date(at));
  const days = Array.from({ length: DAYS }, (_, i) => shift(today, -i)).map((d) => ({
    day: d,
    n: all.filter((r) => dayOf(r.bookedAt) === d).length,
  }));
  const list = recent ? (day ? all.filter((r) => dayOf(r.bookedAt) === day) : all) : all.filter((r) => dayOf(r.bookedAt) === today);
  // Newest booking first in the 5-day tab; by visit date on Booked today (as before).
  if (recent) list.sort((a, b) => +new Date(b.bookedAt) - +new Date(a.bookedAt));
  return {
    tab: recent ? ("recent" as const) : ("today" as const),
    today,
    from5,
    day,
    days,
    todayCount: days[0].n,
    recentCount: all.length,
    rows: list.map((r) => ({
      id: r.id,
      leadId: r.leadId,
      name: r.name,
      mobile: r.mobile,
      apptDate: r.apptDate,
      slot: r.slot,
      district: r.district,
      telecaller: r.telecaller,
      status: r.status,
      bookedAt: r.bookedAt,
      bookedDay: dayOf(r.bookedAt),
      task: taskRow(r),
    })),
  };
}
