"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "@/server/request";
import { db, leads } from "@/db";
import { redirect } from "@/server/request";
import { requireUser } from "@/lib/dal";
import { CallError, clearPresence, deleteLeads, markDone, noteActive, notePresence, reassign, reopen, saveCall, setMobile, updateDetails, type CallInput, type DetailsInput } from "@/lib/calls/service";

export type SaveState = { ok: true; message: string } | { ok: false; error: string };

/**
 * Save the call, mark the lead done and, for a telecaller, open their next lead: the next one in "All my leads"
 * when she is working through that list (`list`), otherwise the next one in today's queue.
 */
export async function saveCallAction(input: CallInput, list?: { next: number | null; back: string } | null): Promise<SaveState> {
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
  if (me.role === "telecaller" && list && /^\/queue\/all(\?|$)/.test(list.back)) {
    // Only a lead that is still hers; at the end of the list, back to the same tab, filters and page.
    const mine =
      list.next && Number.isInteger(list.next)
        ? (await db.select({ id: leads.id }).from(leads).where(and(eq(leads.id, list.next), eq(leads.ownerId, me.id))))[0]
        : undefined;
    redirect(mine ? `/leads/${mine.id}?from=done` : `${list.back}${list.back.includes("?") ? "&" : "?"}saved=1`);
  }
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

/** Calling manager and super-admin only: delete the lead for good. */
export async function deleteLeadAction(leadId: number) {
  await deleteLeadsAction([leadId]);
}

/** Calling manager and super-admin only: delete the selected leads for good (at most 1,000 at a time). */
export async function deleteLeadsAction(leadIds: number[]): Promise<number> {
  await requireUser("manager", "admin");
  if (!Array.isArray(leadIds)) return 0;
  const done = await deleteLeads(leadIds.map(Number));
  for (const p of ["/leads/unassigned", "/review", "/queue", "/dashboard", "/assign"]) revalidatePath(p);
  return done;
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

/** Name, state, district and other details learned on the call. Telecallers on their own leads; managers and admins on any. */
export async function updateDetailsAction(input: DetailsInput): Promise<SaveState> {
  const me = await requireUser();
  try {
    const changed = await updateDetails(input, me);
    revalidatePath(`/leads/${input.leadId}`);
    return { ok: true, message: changed ? "Details saved." : "Nothing changed." };
  } catch (e) {
    if (e instanceof CallError) return { ok: false, error: e.message };
    throw e;
  }
}

/** Her lead page reports the open lead, so the manager sees who is on which lead. Telecallers only. */
export async function pingPresence(leadId: number) {
  const me = await requireUser();
  if (me.role !== "telecaller" || !Number.isInteger(leadId)) return;
  await notePresence(me.id, leadId);
}

// Named ping… so the call does not refetch the page data (see src/router/rpc.ts).
export async function pingLeave(leadId: number) {
  const me = await requireUser();
  if (me.role !== "telecaller" || !Number.isInteger(leadId)) return;
  await clearPresence(me.id, leadId);
}

/** Her My queue / All my leads page reports that she is in the CRM, between leads. Telecallers only. */
export async function pingActive() {
  const me = await requireUser();
  if (me.role !== "telecaller") return;
  await noteActive(me.id);
}
