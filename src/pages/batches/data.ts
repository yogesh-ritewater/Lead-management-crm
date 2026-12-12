"use server";

import { districtOptions, districtUsage, listBatches, PLATFORMS } from "@/lib/batches/service";
import { requireUser } from "@/lib/dal";
import { istDate } from "@/lib/day";

export async function loadBatchesPage() {
  const me = await requireUser("manager", "admin");
  const [list, dists] = await Promise.all([listBatches(), districtOptions()]);
  return { admin: me.role === "admin", list, dists, platforms: PLATFORMS, today: istDate() };
}

export async function loadBatchDistricts() {
  await requireUser("manager", "admin");
  return districtUsage();
}
