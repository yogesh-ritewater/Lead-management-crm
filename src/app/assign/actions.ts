"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/dal";
import { istDate } from "@/lib/day";
import { planErrors, readRange, type Ask } from "@/lib/assign/rules";
import {
  AssignError,
  assignExact,
  assignLeads,
  availability,
  getPlan,
  nowCalling,
  previewLeads,
  setLeave,
  setTarget,
  shareCallbacks,
  takeBack,
  type PlanItem,
  type PreviewLead,
} from "@/lib/assign/service";

export type OverTarget = {
  name: string;
  inList: number;
  room: number;
  asked: number;
  wouldHave: number;
  target: number;
};

export type Entry = { userId: number; give: number; districtId?: number | null };

export type AssignResult =
  | { kind: "confirm"; over: OverTarget[] }
  | { kind: "error"; errors: string[] }
  | { kind: "done"; message: string; tone: "green" | "amber" };

export type PreviewResult =
  | { kind: "error"; errors: string[] }
  | {
      kind: "preview";
      lists: { userId: number; name: string; districtId: number | null; wouldHave: number; target: number; leads: PreviewLead[] }[];
    };

/**
 * Reads the plan the page sent and checks it against today's numbers and the leads available in the dates.
 * People on leave, unknown people and bad numbers are refused here, whatever the page sent.
 */
async function checked(entries: Entry[], from: string | null, to: string | null, mode: "check" | "cap" | "full") {
  const { range, error } = readRange(from, to);
  if (error) return { ok: false as const, errors: [error] };
  const day = istDate();
  const [{ rows }, avail] = await Promise.all([getPlan(day), availability(range)]);

  const errors: string[] = [];
  const known = new Map(rows.map((r) => [r.id, r]));
  for (const e of entries) {
    const r = known.get(e.userId);
    if (!r) errors.push("The plan names someone who is not an active telecaller. Reload the page.");
    else if (r.onLeave && Number(e.give) > 0) errors.push(`${r.name} is on leave today, so she can't be given leads.`);
    if (e.districtId && !avail.districts.some((d) => d.id === e.districtId) && Number(e.give) > 0)
      errors.push(`${r?.name ?? "Someone"}: no unassigned leads in the district chosen for these dates.`);
  }

  const plan = rows.map((r) => {
    const e = entries.find((x) => x.userId === r.id);
    const asked = r.onLeave ? 0 : Number(e?.give ?? 0);
    return { row: r, asked, districtId: Number(e?.districtId) || null };
  });
  const asks: Ask[] = plan.map((p) => ({
    userId: p.row.id,
    name: p.row.name,
    count: mode === "cap" && Number.isInteger(p.asked) ? Math.min(p.asked, p.row.room) : p.asked,
    districtId: p.districtId,
  }));
  errors.push(...planErrors(asks, avail, range));
  if (errors.length) return { ok: false as const, errors: [...new Set(errors)] };
  return { ok: true as const, range, plan, asks };
}

const overOf = (plan: { row: Awaited<ReturnType<typeof getPlan>>["rows"][number]; asked: number }[]): OverTarget[] =>
  plan
    .filter((p) => p.asked > p.row.room)
    .map(({ row, asked }) => ({
      name: row.name,
      inList: row.alreadyInList + row.callsMade,
      room: row.room,
      asked,
      wouldHave: row.alreadyInList + row.callsMade + asked,
      target: row.target,
    }));

const toItems = (asks: Ask[]): PlanItem[] =>
  asks.filter((a) => a.count > 0).map((a) => ({ userId: a.userId, count: a.count, districtId: a.districtId }));

function doneMessage(given: Map<number, number>, names: Map<number, string>): AssignResult {
  revalidatePath("/assign");
  revalidatePath("/leads");
  const total = [...given.values()].reduce((s, n) => s + n, 0);
  const parts = [...given].filter(([, n]) => n).map(([id, n]) => `${names.get(id)} ${n}`);
  return { kind: "done", tone: "green", message: `Assigned ${total} leads: ${parts.join(", ")}.` };
}

/**
 * mode "check": stop and ask if anyone would go over their target.
 * mode "cap": give only up to each person's target.  mode "full": give the numbers as typed.
 * All or nothing: when the leads can't all be given, nothing is assigned and the reason comes back.
 */
export async function assignToday(entries: Entry[], from: string | null, to: string | null, mode: "check" | "cap" | "full") {
  const me = await requireUser("manager", "admin");
  const c = await checked(entries, from, to, mode);
  if (!c.ok) return { kind: "error", errors: c.errors } satisfies AssignResult;

  if (mode === "check") {
    const over = overOf(c.plan);
    if (over.length) return { kind: "confirm", over } satisfies AssignResult;
  }
  const items = toItems(c.asks);
  if (!items.length) {
    revalidatePath("/assign");
    return { kind: "done", tone: "amber", message: "Nothing to assign: every list is already full or the numbers are 0." } satisfies AssignResult;
  }
  try {
    const given = await assignLeads(items, c.range, me.id);
    return doneMessage(given, new Map(c.plan.map((p) => [p.row.id, p.row.name])));
  } catch (e) {
    if (e instanceof AssignError) {
      revalidatePath("/assign");
      return { kind: "error", errors: [e.message] } satisfies AssignResult;
    }
    throw e;
  }
}

/** The exact leads each person would get, so the manager can check them before assigning. */
export async function previewAssign(entries: Entry[], from: string | null, to: string | null): Promise<PreviewResult> {
  await requireUser("manager", "admin");
  const c = await checked(entries, from, to, "full");
  if (!c.ok) return { kind: "error", errors: c.errors };
  const items = toItems(c.asks);
  if (!items.length) return { kind: "error", errors: ["Type how many leads to give before previewing."] };
  try {
    const lists = await previewLeads(items, c.range);
    return {
      kind: "preview",
      lists: lists.map((l) => {
        const p = c.plan.find((x) => x.row.id === l.userId)!;
        return {
          userId: l.userId,
          name: p.row.name,
          districtId: p.districtId,
          wouldHave: p.row.alreadyInList + p.row.callsMade + l.leads.length,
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
export async function assignPreviewed(lists: { userId: number; leadIds: number[] }[], from: string | null, to: string | null) {
  const me = await requireUser("manager", "admin");
  const { range, error } = readRange(from, to);
  if (error) return { kind: "error", errors: [error] } satisfies AssignResult;
  const { rows } = await getPlan(istDate());
  const errors: string[] = [];
  for (const l of lists) {
    const r = rows.find((x) => x.id === l.userId);
    if (!r) errors.push("The list names someone who is not an active telecaller. Reload the page.");
    else if (r.onLeave && l.leadIds.length) errors.push(`${r.name} is now on leave today. Preview again.`);
    if (!l.leadIds.every((id) => Number.isInteger(id) && id > 0)) errors.push("The list has a bad lead ID. Preview again.");
  }
  if (errors.length) return { kind: "error", errors: [...new Set(errors)] } satisfies AssignResult;
  try {
    const given = await assignExact(lists, range, me.id);
    return doneMessage(given, new Map(rows.map((r) => [r.id, r.name])));
  } catch (e) {
    if (e instanceof AssignError) {
      revalidatePath("/assign");
      return { kind: "error", errors: [e.message] } satisfies AssignResult;
    }
    throw e;
  }
}

export async function toggleLeave(userId: number, onLeave: boolean) {
  await requireUser("manager", "admin");
  await setLeave(userId, istDate(), onLeave);
  revalidatePath("/assign");
}

export async function updateTarget(userId: number, target: number) {
  await requireUser("manager", "admin");
  if (!Number.isInteger(target) || target < 0 || target > 1000) return;
  await setTarget(userId, target);
  revalidatePath("/assign");
}

export async function takeBackLeads(userId: number) {
  const me = await requireUser("manager", "admin");
  const n = await takeBack(userId, istDate(), me.id);
  revalidatePath("/assign");
  return n;
}

export async function shareTheirCallbacks(userId: number) {
  const me = await requireUser("manager", "admin");
  const n = await shareCallbacks(userId, istDate(), me.id);
  revalidatePath("/assign");
  return n;
}

/** Polled by Assign today every 20 seconds for the "Calling now" column. */
export async function currentCalls() {
  await requireUser("manager", "admin");
  return nowCalling(istDate());
}
