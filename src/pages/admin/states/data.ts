"use server";

import { listDistricts, listStatesWithCounts } from "@/lib/admin/states";
import { requireUser } from "@/lib/dal";

export async function loadStatesPage({ state }: { state?: string }) {
  await requireUser("admin");
  const list = await listStatesWithCounts();
  const open = list.find((s) => s.id === Number(state)) ?? list[0];
  const dists = open ? await listDistricts(open.id) : [];
  return { list, open: open ?? null, dists };
}
