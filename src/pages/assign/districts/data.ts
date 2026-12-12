"use server";

import { districtCover } from "@/lib/assign/service";
import { requireUser } from "@/lib/dal";

export async function loadDistrictsPage() {
  await requireUser("manager", "admin");
  return districtCover();
}
