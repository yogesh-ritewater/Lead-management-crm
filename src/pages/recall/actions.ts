"use server";

import { readFor, readSource } from "@/lib/assign/rules";
import { getPlan } from "@/lib/assign/service";
import { requireAssigner } from "@/lib/dal";
import { addWorkDays, formatDay, istDate } from "@/lib/day";
import { MAX_PER_PERSON, readFilter, type RecallAsk, type RecallParams } from "@/lib/recall/rules";
import { assignRecall, previewRecall, RecallError, removeRecall, type RecallLead } from "@/lib/recall/service";

export type RecallPreview =
  | { kind: "error"; errors: string[] }
  | { kind: "preview"; lists: { userId: number; name: string; asked: number; leads: RecallLead[] }[] };
export type RecallResult = { kind: "error"; errors: string[] } | { kind: "done"; message: string };

const dayFor = (which: unknown) => (readFor(which) === "tomorrow" ? addWorkDays(istDate(), 1) : istDate());

/** Checks who and how many, whatever the page sent. Returns the telecallers' names. */
async function check(asks: { userId: number; count: number }[], day: string) {
  const { rows } = await getPlan(day);
  const errors: string[] = [];
  const names = new Map(rows.map((r) => [r.id, r.name]));
  const seen = new Set<number>();
  for (const a of asks) {
    const r = rows.find((x) => x.id === a.userId);
    if (!r) errors.push("The plan names someone who is not an active telecaller. Reload the page.");
    else if (!Number.isInteger(a.count) || a.count < 0) errors.push(`${r.name}: type a whole number of leads (0 or more).`);
    else if (a.count > MAX_PER_PERSON) errors.push(`${r.name}: give at most ${MAX_PER_PERSON} recall leads at a time.`);
    else if (a.count > 0 && r.onLeave) errors.push(`${r.name} is on leave that day.`);
    else if (a.count > 0 && !r.oldCalls) errors.push(`${r.name} is on new leads. Switch her off on Assign today to give old leads.`);
    if (seen.has(a.userId)) errors.push(`${r?.name ?? "Someone"} appears twice in the plan.`);
    seen.add(a.userId);
  }
  if (!errors.length && !asks.some((a) => a.count > 0)) errors.push("Type how many leads to give.");
  return { names, errors: [...new Set(errors)] };
}

/** Only active telecallers, from the people "Clear, then assign" was chosen for. */
const cleanIds = (ids: unknown, names: Map<number, string>) => (Array.isArray(ids) ? [...new Set(ids.filter((x): x is number => names.has(x)))] : []);

/** Remove in the popup: takes back one telecaller's uncalled recall leads for the day. Returns how many. */
export async function removeRecallLeads(userId: number, which?: string): Promise<number> {
  const me = await requireAssigner();
  if (!Number.isInteger(userId) || userId <= 0) return 0;
  return removeRecall(userId, me.id, dayFor(which));
}

/** The exact leads each person would get. Only reads ("load…"), so the page is not loaded again. */
export async function loadRecallPreview(asks: RecallAsk[], params: RecallParams, which?: string, clear: number[] = []): Promise<RecallPreview> {
  await requireAssigner();
  const { filter, error } = readFilter(params);
  if (error) return { kind: "error", errors: [error] };
  const { names, errors } = await check(asks, dayFor(which));
  if (errors.length) return { kind: "error", errors };
  const lists = await previewRecall(asks.map((a) => ({ ...a, source: readSource(a.source) })), filter, cleanIds(clear, names), dayFor(which));
  if (!lists.some((l) => l.leads.length)) return { kind: "error", errors: ["No old leads are left for these filters."] };
  return {
    kind: "preview",
    lists: lists.map((l) => ({ ...l, name: names.get(l.userId)!, asked: asks.find((a) => a.userId === l.userId)!.count })),
  };
}

/** Gives out exactly the previewed leads for `day` (the day the preview showed), or nothing at all. */
export async function assignRecallLeads(lists: { userId: number; leadIds: number[] }[], day: string, clear: number[] = []): Promise<RecallResult> {
  const me = await requireAssigner();
  const today = istDate();
  if (day !== today && day !== addWorkDays(today, 1)) return { kind: "error", errors: ["The day has changed. Preview again."] };
  if (!lists.every((l) => Array.isArray(l.leadIds) && l.leadIds.every((id) => Number.isInteger(id) && id > 0)))
    return { kind: "error", errors: ["The list has a bad lead ID. Preview again."] };
  const { names, errors } = await check(lists.map((l) => ({ userId: l.userId, count: l.leadIds.length })), day);
  if (errors.length) return { kind: "error", errors };
  try {
    const given = await assignRecall(lists, me.id, day, cleanIds(clear, names));
    const total = [...given.values()].reduce((s, n) => s + n, 0);
    const who = [...given].map(([id, n]) => `${names.get(id)} ${n}`).join(", ");
    return { kind: "done", message: `${total} old leads given to call on ${formatDay(day, true)}: ${who}.` };
  } catch (e) {
    if (e instanceof RecallError) return { kind: "error", errors: [e.message] };
    throw e;
  }
}
