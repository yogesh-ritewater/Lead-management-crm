"use server";

import { and, eq } from "drizzle-orm";
import { db, users } from "@/db";
import { requireUser } from "@/lib/dal";
import { isDay } from "@/lib/assign/rules";
import { istDate } from "@/lib/day";
import { ALL_TABS, getAllMine, getQueue, isAllTab, myDateRange } from "@/lib/queue/service";
import { notFound, redirect } from "@/server/request";

const PAGE = 100;

export async function loadAllMyLeadsPage(sp: { tab?: string; user?: string; q?: string; page?: string; by?: string; from?: string; to?: string }) {
  const me = await requireUser("telecaller", "manager", "admin");
  // As on My queue: a manager or admin may look at one telecaller's leads (?user=ID). Read-only.
  const viewing = me.role === "telecaller" ? null : Number(sp.user) || null;
  if (me.role !== "telecaller" && !viewing) redirect("/assign");
  const owner = viewing
    ? (await db.select({ id: users.id, name: users.name }).from(users).where(and(eq(users.id, viewing), eq(users.role, "telecaller"))))[0]
    : null;
  if (viewing && !owner) notFound();

  const userId = owner?.id ?? me.id;
  const tab = isAllTab(sp.tab) ? sp.tab : "all";
  const q = (sp.q ?? "").trim().slice(0, 100);
  const page = Math.max(1, Math.floor(Number(sp.page)) || 1);
  const day = istDate();
  // Date filter: lead date or last called; a bad or reversed range is ignored rather than showing nothing.
  const by: "called" | "lead" = sp.by === "called" ? "called" : "lead";
  let from = isDay(sp.from) ? sp.from! : null;
  let to = isDay(sp.to) ? sp.to! : null;
  if (from && to && from > to) [from, to] = [to, from];
  // From/To start filled with the whole range her leads cover. Sent back unchanged, that range is no filter at all,
  // so a plain search still finds never-called leads and sheet dates typed in the future.
  const ranges = await myDateRange(userId);
  const fullTo = ranges[by].to && ranges[by].to! > day ? day : ranges[by].to;
  if (from === ranges[by].from && to === fullTo) from = to = null;
  const [today, all] = await Promise.all([getQueue(userId, day), getAllMine(userId, tab, q, { by, from, to }, page, PAGE)]);
  const filtered = !!(q || from || to);

  return { owner: owner ?? null, tab, q, page, day, by, from, to, ranges, today, all, filtered, ALL_TABS };
}
