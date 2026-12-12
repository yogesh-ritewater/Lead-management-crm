"use server";

import { listLookups } from "@/lib/admin/service";
import { requireUser } from "@/lib/dal";

export async function loadListsPage() {
  await requireUser("admin");
  const lists = await listLookups();
  return { lists };
}
