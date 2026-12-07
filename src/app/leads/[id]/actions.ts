"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/dal";
import { CallError, markDone, reassign, reopen, saveCall, setMobile, type CallInput } from "@/lib/calls/service";

export type SaveState = { ok: true; message: string } | { ok: false; error: string };

export async function saveCallAction(input: CallInput): Promise<SaveState> {
  const me = await requireUser();
  try {
    await saveCall(input, me);
  } catch (e) {
    if (e instanceof CallError) return { ok: false, error: e.message };
    throw e;
  }
  revalidatePath(`/leads/${input.leadId}`);
  revalidatePath("/queue");
  return { ok: true, message: "Saved. Click Mark as done to open the next lead." };
}

export async function markDoneAction(leadId: number): Promise<SaveState> {
  const me = await requireUser();
  let next: number | null;
  try {
    next = await markDone(leadId, me);
  } catch (e) {
    if (e instanceof CallError) return { ok: false, error: e.message };
    throw e;
  }
  revalidatePath("/queue");
  if (me.role === "telecaller") redirect(next ? `/leads/${next}?from=done` : "/queue?tab=done");
  revalidatePath(`/leads/${leadId}`);
  return { ok: true, message: "Marked as done." };
}

export async function reassignAction(leadId: number, ownerId: number | null) {
  const me = await requireUser("manager", "admin");
  await reassign(leadId, ownerId, me);
  revalidatePath(`/leads/${leadId}`);
}

export async function reopenAction(leadId: number) {
  const me = await requireUser("manager", "admin");
  await reopen(leadId, me);
  revalidatePath(`/leads/${leadId}`);
}

export async function setMobileAction(leadId: number, mobile: string): Promise<SaveState> {
  const me = await requireUser("manager", "admin");
  try {
    await setMobile(leadId, mobile, me);
  } catch (e) {
    if (e instanceof CallError) return { ok: false, error: e.message };
    throw e;
  }
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/leads/unassigned");
  return { ok: true, message: "Number saved." };
}
