"use server";

import { requireAssigner, requireUser } from "@/lib/dal";
import { addWorkDays, formatDay, istDate } from "@/lib/day";
import { planErrors, readFor, readRange, readSource, type Ask } from "@/lib/assign/rules";

/** The day leads are given for: today, or the next working day. */
const dayFor = (which: unknown) => (readFor(which) === "tomorrow" ? addWorkDays(istDate(), 1) : istDate());
import {
  AssignError,
  assignExact,
  availability,
  getPlan,
  nowCalling,
  previewLeads,
  removeToday,
  setLeave,
  setOldCalls,
  setPreferredSource,
  setTarget,
  shareCallbacks,
  takeBack,
  type PlanItem,
  type PreviewLead,
} from "@/lib/assign/service";

export type Entry = { userId: number; give: number };

export type AssignResult =
  | { kind: "error"; errors: string[] }
  | { kind: "done"; message: string; tone: "green" | "amber" };

export type PreviewResult =
  | { kind: "error"; errors: string[] }
  | {
      kind: "preview";
      lists: { userId: number; name: string; districts: string[]; own: number; asked: number; wouldHave: number; clears: number; target: number; leads: PreviewLead[] }[];
    };

/**
 * Reads the plan the page sent and checks it against today's numbers and the leads available in the dates.
 * People on leave, unknown people and bad numbers are refused here, whatever the page sent.
 */
async function checked(entries: Entry[], from: string | null, to: string | null, day: string) {
  const { range, error } = readRange(from, to);
  if (error) return { ok: false as const, errors: [error] };
  const [{ rows }, avail] = await Promise.all([getPlan(day), availability(range)]);

  const errors: string[] = [];
  const known = new Map(rows.map((r) => [r.id, r]));
  for (const e of entries) {
    const r = known.get(e.userId);
    if (!r) errors.push("The plan names someone who is not an active telecaller. Reload the page.");
    else if (r.onLeave && Number(e.give) > 0) errors.push(`${r.name} is on leave today, so she can't be given leads.`);
    else if (r.oldCalls && Number(e.give) > 0) errors.push(`${r.name} is on old leads. Switch her on to give new leads.`);
  }

  const plan = rows.map((r) => {
    const e = entries.find((x) => x.userId === r.id);
    const asked = r.onLeave || r.oldCalls ? 0 : Number(e?.give ?? 0);
    return { row: r, asked };
  });
  const asks: Ask[] = plan.map((p) => ({
    userId: p.row.id,
    name: p.row.name,
    count: p.asked,
  }));
  errors.push(...planErrors(asks, avail, range));
  if (errors.length) return { ok: false as const, errors: [...new Set(errors)] };
  return { ok: true as const, range, plan, asks };
}

const toItems = (asks: Ask[]): PlanItem[] =>
  asks.filter((a) => a.count > 0).map((a) => ({ userId: a.userId, count: a.count }));

/**
 * "Assigned 300 leads: Naina 150 (40 from her districts), …". own = leads from her districts (district assign only);
 * asked = what each was meant to get, to say who got fewer because the leads ran out.
 */
function doneMessage(
  given: Map<number, number>,
  names: Map<number, string>,
  own?: Map<number, number>,
  asked?: Map<number, number>,
): AssignResult {
  const total = [...given.values()].reduce((s, n) => s + n, 0);
  const parts = [...given]
    .filter(([, n]) => n)
    .map(([id, n]) => `${names.get(id)} ${n}${own?.get(id) ? ` (${own.get(id)} from her districts)` : ""}`);
  const short = asked ? [...asked].filter(([id, want]) => (given.get(id) ?? 0) < want) : [];
  if (!total) return { kind: "done", tone: "amber", message: "No leads could be given: none are left for these dates." };
  const note = short.length
    ? ` Not enough leads for everyone: ${short.map(([id, want]) => `${names.get(id)} got ${given.get(id) ?? 0} of ${want}`).join(", ")}.`
    : "";
  return { kind: "done", tone: short.length ? "amber" : "green", message: `Assigned ${total} leads: ${parts.join(", ")}.${note}` };
}

/** The exact leads each person would get, so the manager can check them before assigning. */
/** Only active telecallers' ids, from the people the manager chose "Clear today's leads, then assign" for. */
const cleanIds = (ids: unknown) => (Array.isArray(ids) ? ids.filter((x): x is number => Number.isInteger(x) && x > 0) : []);

export async function previewAssign(
  entries: Entry[],
  from: string | null,
  to: string | null,
  clearUsers: number[] = [],
  which?: string,
): Promise<PreviewResult> {
  await requireAssigner();
  const day = dayFor(which);
  const c = await checked(entries, from, to, day);
  if (!c.ok) return { kind: "error", errors: c.errors };
  const items = toItems(c.asks);
  if (!items.length) return { kind: "error", errors: ["Type how many leads to give before previewing."] };
  try {
    // Only people getting leads now: someone left at 0 keeps hers, whatever was picked for her before.
    const clear = cleanIds(clearUsers).filter((id) => items.some((i) => i.userId === id));
    const lists = await previewLeads(items, c.range, clear, day);
    return {
      kind: "preview",
      lists: lists.map((l) => {
        const p = c.plan.find((x) => x.row.id === l.userId)!;
        return {
          userId: l.userId,
          name: p.row.name,
          districts: p.row.districts,
          own: l.own,
          asked: items.find((i) => i.userId === l.userId)?.count ?? 0,
          // Today's uncalled leads are taken back before the fresh set is given.
          wouldHave: p.row.alreadyInList - (clear.includes(l.userId) ? p.row.uncalledToday : 0) + p.row.callsMade + l.leads.length,
          clears: clear.includes(l.userId) ? p.row.uncalledToday : 0,
          target: p.row.target,
          leads: l.leads,
        };
      }),
    };
  } catch (e) {
    if (e instanceof AssignError) return { kind: "error", errors: [e.message] };
    throw e;
  }
}

/** Assigns exactly the previewed leads. Refused in full if any of them was taken or changed since the preview. */
export async function assignPreviewed(
  lists: { userId: number; leadIds: number[] }[],
  from: string | null,
  to: string | null,
  clearUsers: number[] = [],
  which?: string,
) {
  const me = await requireAssigner();
  const { range, error } = readRange(from, to);
  if (error) return { kind: "error", errors: [error] } satisfies AssignResult;
  const day = dayFor(which);
  const { rows } = await getPlan(day);
  const errors: string[] = [];
  for (const l of lists) {
    const r = rows.find((x) => x.id === l.userId);
    if (!r) errors.push("The list names someone who is not an active telecaller. Reload the page.");
    else if (r.onLeave && l.leadIds.length) errors.push(`${r.name} is now on leave today. Preview again.`);
    else if (r.oldCalls && l.leadIds.length) errors.push(`${r.name} is now on old leads. Preview again.`);
    if (!l.leadIds.every((id) => Number.isInteger(id) && id > 0)) errors.push("The list has a bad lead ID. Preview again.");
  }
  if (errors.length) return { kind: "error", errors: [...new Set(errors)] } satisfies AssignResult;
  try {
    const clear = cleanIds(clearUsers).filter((id) => rows.some((r) => r.id === id && !r.oldCalls) && lists.some((l) => l.userId === id)); // as in the preview
    const given = await assignExact(lists, range, me.id, clear, day);
    const res = doneMessage(given, new Map(rows.map((r) => [r.id, r.name])));
    // Say which day they are for, when it is not today.
    if (res.kind === "done" && day !== istDate()) res.message = res.message.replace(/^Assigned/, `Assigned for ${formatDay(day, true)}:`);
    return res;
  } catch (e) {
    if (e instanceof AssignError) {
      return { kind: "error", errors: [e.message] } satisfies AssignResult;
    }
    throw e;
  }
}

/** Takes back one telecaller's leads given today that she has not called yet (back to Unassigned). */
export async function removeTodaysLeads(userId: number, which?: string) {
  const me = await requireAssigner();
  if (!Number.isInteger(userId) || userId <= 0) return 0;
  const n = await removeToday(userId, me.id, dayFor(which));
  return n;
}

export async function toggleLeave(userId: number, onLeave: boolean, which?: string) {
  await requireUser("manager", "admin");
  await setLeave(userId, dayFor(which), onLeave);
}

export async function updateTarget(userId: number, target: number) {
  await requireUser("manager", "admin");
  if (!Number.isInteger(target) || target < 0 || target > 1000) return;
  await setTarget(userId, target);
}

/** Lead source column: the source this telecaller is given first ("" = none). */
export async function updatePreferredSource(userId: number, source: string) {
  await requireAssigner();
  if (source !== "" && !readSource(source)) return;
  await setPreferredSource(userId, readSource(source));
}

/** The on/off switch: on = new leads from here, off = old leads (Recall old leads). */
export async function updateOldCalls(userId: number, oldCalls: boolean) {
  await requireAssigner();
  if (!Number.isInteger(userId) || typeof oldCalls !== "boolean") return;
  await setOldCalls(userId, oldCalls);
}

export async function takeBackLeads(userId: number) {
  const me = await requireAssigner();
  const n = await takeBack(userId, istDate(), me.id);
  return n;
}

export async function shareTheirCallbacks(userId: number) {
  const me = await requireAssigner();
  const n = await shareCallbacks(userId, istDate(), me.id);
  return n;
}

/** Polled by Assign today every 20 seconds for the "Calling now" column. */
export async function loadCurrentCalls() {
  await requireUser("manager", "admin");
  return nowCalling(istDate());
}
