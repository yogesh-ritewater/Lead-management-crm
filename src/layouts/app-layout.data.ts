"use server";

import { requireUser } from "@/lib/dal";
import { activeStates, currentStateId } from "@/lib/state";

/** What the top bar needs: the signed-in user, the states and the chosen one. */
export async function loadHeader() {
  const me = await requireUser();
  const [states, stateId] = await Promise.all([activeStates(), currentStateId()]);
  return { me, states, stateId };
}
