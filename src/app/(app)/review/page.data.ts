"use server";

import { requireUser } from "@/lib/dal";
import { istDate } from "@/lib/day";
import { isDay } from "@/lib/assign/rules";
import type { DateFilter } from "@/lib/queue/service";
import { GROUPS, groupCounts, groupList, groupTotal, isGroup, noDateByOwner } from "@/lib/review/service";

type SP = { group?: string; page?: string; q?: string; by?: string; from?: string; to?: string };

export async function loadReviewPage({ sp, perPage }: { sp: SP; perPage: number }) {
  await requireUser("manager", "admin");
  // Date filter: lead date (import day when the sheet gave none) or last called. A reversed range is swapped.
  const by: DateFilter["by"] = sp.by === "called" ? "called" : "lead";
  let from = isDay(sp.from) ? sp.from : null;
  let to = isDay(sp.to) ? sp.to : null;
  if (from && to && from > to) [from, to] = [to, from];
  const dates: DateFilter | undefined = from || to ? { by, from, to } : undefined;

  const counts = await groupCounts(dates);
  const group = isGroup(sp.group) ? sp.group : (counts.find((c) => c.key !== "all" && c.n > 0)?.key ?? "all");
  const page = Math.max(1, Number(sp.page) || 1);
  const q = group === "all" ? (sp.q ?? "").trim().slice(0, 100) : "";
  const total = q ? await groupTotal(group, q, dates) : counts.find((c) => c.key === group)!.n;
  const [rows, owners] = await Promise.all([groupList(group, page, perPage, q, dates), group === "nodate" ? noDateByOwner() : Promise.resolve(null)]);
  const today = istDate();
  return { by, from, to, dates: dates ?? null, counts, group, help: GROUPS[group].help, page, q, total, rows, owners, today };
}
