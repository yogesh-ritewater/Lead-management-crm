"use server";

import { readRange } from "@/lib/assign/rules";
import { availability, getPlan, nowCalling } from "@/lib/assign/service";
import { requireUser } from "@/lib/dal";
import { istDate } from "@/lib/day";

export async function loadAssignPage({ from, to }: { from?: string; to?: string }) {
  await requireUser("manager", "admin");
  const { range, error } = readRange(from, to);
  const day = istDate();
  const [{ rows }, avail, calling] = await Promise.all([
    getPlan(day),
    availability(error ? { from: null, to: null } : range),
    nowCalling(day),
  ]);
  return { day, range, error, rows, avail, calling };
}
