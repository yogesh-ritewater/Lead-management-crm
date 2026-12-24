"use server";

import { and, eq } from "drizzle-orm";
import { db, leads } from "@/db";
import { redirect } from "@/server/request";
import { requireAssigner, requireUser } from "@/lib/dal";
import { CallError, clearPresence, deleteLeads, markDone, nextInQueue, noteActive, notePresence, reassign, reopen, saveCall, setMobile, updateDetails, type CallInput, type DetailsInput } from "@/lib/calls/service";

export type SaveState = { ok: true; message: string } | { ok: false; error: string };

/**
 * Save the call, mark the lead done and open the next lead: the next one in the list the lead was opened from
 * (`list`: a queue tab, All my leads, Leads…), in the order shown. At the end of that list, back to it.
 * A telecaller who opened the lead some other way gets the next one in today's queue.
 */
export async function saveCallAction(input: CallInput, list?: { next: number | null; back: string } | null): Promise<SaveState> {
  const me = await requireUser();
  try {
    await saveCall(input, me);
    await markDone(input.leadId, me);
  } catch (e) {
    if (e instanceof CallError) return { ok: false, error: e.message };
    throw e;
  }
  const back = list && /^\/(?!\/)/.test(list.back) ? list.back : null; // a page of this app only
  if (back) {
    // A telecaller only moves on to a lead that is still hers.
    const nextId = list?.next && Number.isInteger(list.next) ? list.next : null;
    const ok = nextId
      ? (
          await db
            .select({ id: leads.id })
            .from(leads)
            .where(me.role === "telecaller" ? and(eq(leads.id, nextId), eq(leads.ownerId, me.id)) : eq(leads.id, nextId))
        )[0]
      : undefined;
    redirect(ok ? `/leads/${ok.id}?from=done` : `${back}${back.includes("?") ? "&" : "?"}saved=1`);
  }
  if (me.role === "telecaller") {
    const next = await nextInQueue(me, input.leadId);
    redirect(next ? `/leads/${next}?from=done` : "/queue?tab=done");
  }
  return { ok: true, message: "Saved." };
}

export async function reassignAction(leadId: number, ownerId: number | null) {
  const me = await requireAssigner();
  await reassign(leadId, ownerId, me);
}

export async function reopenAction(leadId: number) {
  const me = await requireUser("manager", "admin");
  await reopen(leadId, me);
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
  return { ok: true, message: "Number saved." };
}

/** Name, state, district and other details learned on the call. Telecallers on their own leads; managers and admins on any. */
export async function updateDetailsAction(input: DetailsInput): Promise<SaveState> {
  const me = await requireUser();
  try {
    const changed = await updateDetails(input, me);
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
