"use server";

import { revalidatePath } from "@/server/request";
import { requireUser } from "@/lib/dal";
import { markRepeatDuplicate, ReviewError, scheduleNoDate } from "@/lib/review/service";

export type ReviewState = { ok: true; message: string } | { ok: false; error: string } | null;

export async function scheduleAction(_p: ReviewState, f: FormData): Promise<ReviewState> {
  const me = await requireUser("manager", "admin");
  const owner = String(f.get("owner") ?? "");
  try {
    const r = await scheduleNoDate(owner ? Number(owner) : null, String(f.get("start") ?? ""), Number(f.get("perDay")), me);
    revalidatePath("/review");
    revalidatePath("/dashboard");
    return { ok: true, message: r.leads ? `${r.leads.toLocaleString("en-IN")} leads got a next-call date, over ${r.days} working days.` : "No leads left without a date here." };
  } catch (e) {
    if (e instanceof ReviewError) return { ok: false, error: e.message };
    throw e;
  }
}

export async function markDuplicateAction(leadId: number) {
  const me = await requireUser("manager", "admin");
  await markRepeatDuplicate(leadId, me);
  revalidatePath("/review");
  revalidatePath("/dashboard");
}
