"use server";

import { requireUser } from "@/lib/dal";
import {
  ageing,
  backlog,
  breakdown,
  funnel,
  targetHistory,
  telecallerTable,
  todayFigures,
} from "@/lib/dashboard/service";
import { istDate } from "@/lib/day";
import { needsDecisionCount } from "@/lib/review/service";
import { bookedOn } from "@/lib/appointments/booked";

const isDay = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
// With no dates picked the range covers everything: from this day up to today.
const EARLIEST = "2000-01-01";
const BY = ["source", "district", "batch"] as const;

export async function loadDashboardPage(sp: { from?: string; to?: string; by?: string }) {
  await requireUser("manager", "admin");
  const today = istDate();
  const to = isDay(sp.to) ? sp.to! : today;
  const from = isDay(sp.from) ? sp.from! : EARLIEST;
  const by = BY.find((b) => b === sp.by) ?? "source";

  const [t, age, fun, tcs, hist, back, split, sheet, booked] = await Promise.all([
    todayFigures(today),
    ageing(today),
    funnel(from, to),
    telecallerTable(from, to, today),
    targetHistory(today),
    backlog(today),
    breakdown(by, from, to),
    needsDecisionCount(),
    bookedOn(today).then((r) => r.length),
  ]);
  return { today, t, age, fun, tcs, hist, back, split, sheet, booked };
}
