"use server";

import { asc, eq } from "drizzle-orm";
import { db, districts, lookupValues } from "@/db";
import { requireAssigner } from "@/lib/dal";
import { isVL } from "@/lib/import/normalize";
import { istDate } from "@/lib/day";
import { activeStates, currentStateId } from "@/lib/state";

export async function loadAddLeadPage() {
  await requireAssigner();
  const [states, stateId, dists, lists] = await Promise.all([
    activeStates(),
    currentStateId(),
    db.select({ id: districts.id, name: districts.name, stateId: districts.stateId }).from(districts).orderBy(asc(districts.name)),
    db
      .select({ list: lookupValues.list, value: lookupValues.value })
      .from(lookupValues)
      .where(eq(lookupValues.isActive, true))
      .orderBy(asc(lookupValues.sortOrder)),
  ]);
  const of = (l: string) => lists.filter((x) => x.list === l).map((x) => x.value);
  return {
    today: istDate(),
    states: states.map((s) => ({ id: s.id, name: s.name })),
    stateId: stateId ?? states[0]?.id ?? null,
    districts: dists,
    sources: of("lead_source").filter((v) => !isVL(v)), // VL is Inbound
    segments: of("segment"),
    slots: of("time_slot"),
  };
}
