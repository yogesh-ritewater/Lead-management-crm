"use server";

import { readFor } from "@/lib/assign/rules";
import { getPlan } from "@/lib/assign/service";
import { requireUser } from "@/lib/dal";
import { addWorkDays, istDate } from "@/lib/day";
import { recallBatch, recallHistory } from "@/lib/recall/history";
import { readFilter, type RecallParams } from "@/lib/recall/rules";
import { recallCounts } from "@/lib/recall/service";

export async function loadRecallPage(p: RecallParams & { for?: string }) {
  const me = await requireUser("manager", "admin");
  const { filter, error } = readFilter(p);
  const today = istDate();
  const tomorrow = addWorkDays(today, 1);
  const which = readFor(p.for);
  const day = which === "tomorrow" ? tomorrow : today;
  const [{ rows }, counts] = await Promise.all([getPlan(day), recallCounts(filter, day)]);
  return {
    today, tomorrow, day, which, filter, error, counts, canAssign: me.canAssign,
    people: rows.map((r) => ({
      id: r.id, name: r.name, onLeave: r.onLeave, oldCalls: r.oldCalls, districts: r.districts, preferredSource: r.preferredSource, target: r.target, callsMade: r.callsMade,
      newLeads: r.newToday, callbacks: r.dueToday + r.confirm,
    })),
  };
}

/** The latest past recalls for the History panel. */
export async function loadRecallHistory(limit: number) {
  await requireUser("manager", "admin");
  return recallHistory(Number.isInteger(limit) ? Math.min(Math.max(limit, 1), 1000) : 20);
}

/** The leads of one past recall, named by its exact time and telecaller. */
export async function loadRecallBatch(at: string, userId: number) {
  await requireUser("manager", "admin");
  if (!Number.isInteger(userId) || typeof at !== "string" || !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(\.\d+)?[+-]\d\d(:\d\d)?$/.test(at)) return [];
  return recallBatch(at, userId);
}
