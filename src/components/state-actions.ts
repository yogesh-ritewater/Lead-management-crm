"use server";

import { cookies } from "@/server/request";
import { revalidatePath } from "@/server/request";
import { requireUser } from "@/lib/dal";
import { STATE_COOKIE, activeStates } from "@/lib/state";

/** Switch the state the app shows. "all" = every state. */
export async function chooseState(value: string) {
  await requireUser();
  const jar = await cookies();
  const id = Number(value);
  if (value !== "all" && (await activeStates()).some((s) => s.id === id)) {
    jar.set(STATE_COOKIE, String(id), { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", httpOnly: true });
  } else jar.delete(STATE_COOKIE);
  revalidatePath("/", "layout");
}
