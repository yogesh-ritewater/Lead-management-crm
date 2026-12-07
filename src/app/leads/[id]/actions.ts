"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/dal";
import { CallError, clearPresence, markDone, notePresence, reassign, reopen, saveCall, setMobile, type CallInput } from "@/lib/calls/service";

export type SaveState = { ok: true; message: string } | { ok: false; error: string };

/** Save the call, mark the lead done and, for a telecaller, open their next lead. */
export async function saveCallAction(input: CallInput): Promise<SaveState> {
  const me = await requireUser();
  let next: number | null;
  try {
    await saveCall(input, me);
    next = await markDone(input.leadId, me);
  } catch (e) {
    if (e instanceof CallError) return { ok: false, error: e.message };
    throw e;
  }
  revalidatePath("/queue");
  if (me.role === "telecaller") redirect(next ? `/leads/${next}?from=done` : "/queue?tab=done");
  revalidatePath(`/leads/${input.leadId}`);
  return { ok: true, message: "Saved." };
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

/** Her lead page reports the open lead, so the manager sees who is on which lead. Telecallers only. */
export async function pingPresence(leadId: number) {
  const me = await requireUser();
  if (me.role !== "telecaller" || !Number.isInteger(leadId)) return;
  await notePresence(me.id, leadId);
}

export async function leavePresence(leadId: number) {
  const me = await requireUser();
  if (me.role !== "telecaller" || !Number.isInteger(leadId)) return;
  await clearPresence(me.id, leadId);
}
