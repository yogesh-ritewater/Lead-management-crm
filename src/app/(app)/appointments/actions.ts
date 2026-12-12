"use server";

import { revalidatePath } from "@/server/request";
import { clearChanged, createExport } from "@/lib/appointments/service";
import { requireUser } from "@/lib/dal";

export type ExportState = { ok: true; exportId: number } | { ok: false; error: string };

/** Marks all booked, un-exported appointments as exported. The client then downloads the file. */
export async function exportForSolarOps(): Promise<ExportState> {
  const me = await requireUser("manager", "admin");
  const id = await createExport(me.id);
  revalidatePath("/appointments");
  return id ? { ok: true, exportId: id } : { ok: false, error: "No appointments waiting to be exported." };
}

export async function markSolarOpsUpdated(apptId: number) {
  await requireUser("manager", "admin");
  await clearChanged(apptId);
  revalidatePath("/appointments");
}
