"use server";

import { asc } from "drizzle-orm";
import { db, districts } from "@/db";
import { getLeadDetail } from "@/lib/calls/service";
import { requireUser } from "@/lib/dal";
import { istDate } from "@/lib/day";
import { activeStates } from "@/lib/state";
import { notFound } from "@/server/request";

export async function loadLeadPage({ id: rawId }: { id: string }) {
  const me = await requireUser();
  const id = Number(rawId);
  if (!Number.isInteger(id)) notFound();
  const d = await getLeadDetail(id, me);
  if (!d) notFound();
  const today = istDate();
  const [stateList, districtList] = await Promise.all([
    activeStates(),
    db.select({ id: districts.id, name: districts.name, stateId: districts.stateId }).from(districts).orderBy(asc(districts.name)),
  ]);
  // eventLabel is a function (it can't go to the browser): each history event carries its label instead.
  const { eventLabel, ...rest } = d;
  const history = d.history.map((h) => ({ ...h, label: h.kind === "event" ? eventLabel(h.type, h.oldValue, h.newValue) : null }));
  return { me: { id: me.id, role: me.role, canAssign: me.canAssign }, d: { ...rest, history }, today, stateList, districtList };
}
