"use server";

import { requireAssigner } from "@/lib/dal";

export async function loadMasterSheetPage() {
  await requireAssigner();
  return null;
}
