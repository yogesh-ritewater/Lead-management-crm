"use server";

import { revalidatePath } from "@/server/request";
import { redirect } from "@/server/request";
import { requireUser } from "@/lib/dal";
import { saveDistrictCover } from "@/lib/assign/service";

/** Saves the ticked boxes (named "c_<telecaller>_<district>") as who covers which district. */
export async function saveCover(form: FormData) {
  await requireUser("manager", "admin");
  const links = [...form.keys()]
    .map((k) => /^c_(\d+)_(\d+)$/.exec(k))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => ({ userId: Number(m[1]), districtId: Number(m[2]) }));
  await saveDistrictCover(links);
  revalidatePath("/assign");
  redirect("/assign/districts?saved=1");
}
