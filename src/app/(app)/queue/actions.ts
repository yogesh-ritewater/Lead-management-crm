"use server";

import { revalidatePath } from "@/server/request";
import { requireUser } from "@/lib/dal";
import { istDate } from "@/lib/day";
import { setShortfallReason } from "@/lib/queue/service";

/** The telecaller's optional note for today (stored with her day's figures; blank clears it). */
export async function saveDayNote(note: string) {
  const me = await requireUser("telecaller");
  await setShortfallReason(me.id, istDate(), note.trim().slice(0, 1000) || null);
  revalidatePath("/queue");
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/notes");
}
