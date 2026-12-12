"use server";

import { listUsers } from "@/lib/admin/service";
import { requireUser } from "@/lib/dal";

export async function loadUsersPage() {
  const me = await requireUser("admin");
  const list = await listUsers();
  return { meId: me.id, list };
}
