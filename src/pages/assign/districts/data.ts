"use server";

import { districtCover } from "@/lib/assign/service";
import { requireAssigner } from "@/lib/dal";

export async function loadDistrictsPage() {
  await requireAssigner();
  return districtCover();
}
