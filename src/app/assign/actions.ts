"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/dal";
import { istDate } from "@/lib/day";
import { assignLeads, getPlan, setLeave, setTarget, shareCallbacks, takeBack } from "@/lib/assign/service";

export type OverTarget = {
  name: string;
  inList: number;
  room: number;
  asked: number;
  wouldHave: number;
  target: number;
};

export type AssignResult =
  { kind: "confirm"; over: OverTarget[] } | { kind: "done"; message: string; tone: "green" | "amber" };

/**
 * mode "check": stop and ask if anyone would go over their target.
 * mode "cap": give only up to each person's target.  mode "full": give the numbers as typed.
 */
export async function assignToday(
  entries: { userId: number; give: number; districtId?: number | null }[],
  mode: "check" | "cap" | "full",
) {
  const me = await requireUser("manager", "admin");
  const day = istDate();
  const { rows } = await getPlan(day);

  const plan = rows.map((r) => {
    const asked = Math.max(0, Math.floor(entries.find((e) => e.userId === r.id)?.give ?? 0));
    return { row: r, asked: r.onLeave ? 0 : asked };
  });
  const over = plan.filter((p) => p.asked > p.row.room);
  if (mode === "check" && over.length)
    return {
      kind: "confirm",
      over: over.map(({ row, asked }) => ({
        name: row.name,
        inList: row.alreadyInList + row.callsMade,
        room: row.room,
        asked,
        wouldHave: row.alreadyInList + row.callsMade + asked,
        target: row.target,
      })),
    } satisfies AssignResult;

  const final = plan.map((p) => ({
    userId: p.row.id,
    count: mode === "cap" ? Math.min(p.asked, p.row.room) : p.asked,
    districtId: Number(entries.find((e) => e.userId === p.row.id)?.districtId) || null,
  }));
  if (!final.some((f) => f.count > 0)) {
    revalidatePath("/assign");
    return {
      kind: "done",
      tone: "amber",
      message: "Nothing to assign: every list is already full or the numbers are 0.",
    } satisfies AssignResult;
  }

  const { given, short } = await assignLeads(final, me.id);
  revalidatePath("/assign");
  revalidatePath("/leads");
  const total = [...given.values()].reduce((s, n) => s + n, 0);
  const parts = rows.filter((r) => given.get(r.id)).map((r) => `${r.name} ${given.get(r.id)}`);
  let message = `Assigned ${total} leads${parts.length ? ": " + parts.join(", ") : ""}.`;
  if (short > 0)
    message += ` ${short} could not be given: not enough unassigned leads${final.some((f) => f.districtId) ? " in the district chosen" : ""}, or another manager took them a moment ago.`;
  return { kind: "done", tone: short > 0 ? "amber" : "green", message } satisfies AssignResult;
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
