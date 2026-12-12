"use server";

import { requireUser } from "@/lib/dal";
import { redirect } from "@/server/request";

// Home sends each role to its start screen: telecallers to their queue, managers and admins to Assign today.
export async function loadHome() {
  const me = await requireUser();
  redirect(me.role === "telecaller" ? "/queue" : "/assign");
}
