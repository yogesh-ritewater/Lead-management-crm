"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/dal";
import { istDate } from "@/lib/day";
import { setShortfallReason } from "@/lib/queue/service";

export async function saveShortfall(reason: string) {
  const me = await requireUser("telecaller");
  await setShortfallReason(me.id, istDate(), reason.trim().slice(0, 200) || null);
  revalidatePath("/queue");
  revalidatePath("/dashboard");
}
