"use server";

import { requireUser } from "@/lib/dal";

export async function loadMasterSheetPage() {
  await requireUser("manager", "admin");
  return null;
}
