"use server";

import { readFor, readRange } from "@/lib/assign/rules";
import { availability, getPlan, nowCalling } from "@/lib/assign/service";
import { requireUser } from "@/lib/dal";
import { addWorkDays, istDate } from "@/lib/day";

export async function loadAssignPage({ from, to, for: forParam }: { from?: string; to?: string; for?: string }) {
  const me = await requireUser("manager", "admin");
  const { range, error } = readRange(from, to);
  const today = istDate();
  const which = readFor(forParam);
  // Tomorrow = the next working day (Sunday skipped).
  const day = which === "tomorrow" ? addWorkDays(today, 1) : today;
  const [{ rows }, avail, calling] = await Promise.all([
    getPlan(day),
    availability(error ? { from: null, to: null } : range),
    nowCalling(today),
  ]);
  return { today, day, which, tomorrow: addWorkDays(today, 1), range, error, rows, avail, calling, canAssign: me.canAssign };
}
