"use server";

import { and, eq } from "drizzle-orm";
import { db, users } from "@/db";
import { requireUser } from "@/lib/dal";
import { istDate } from "@/lib/day";
import { getQueue, pastNotes } from "@/lib/queue/service";
import { notFound, redirect } from "@/server/request";

export async function loadQueuePage({ user }: { user?: string }) {
  const me = await requireUser("telecaller", "manager", "admin");
  // A manager or admin opens a telecaller's list from Assign today (?user=ID) to see what she has to call. Read-only.
  const viewing = me.role === "telecaller" ? null : Number(user) || null;
  if (me.role !== "telecaller" && !viewing) redirect("/assign");
  const day = istDate();
  const owner = viewing
    ? (await db.select({ id: users.id, name: users.name }).from(users).where(and(eq(users.id, viewing), eq(users.role, "telecaller"))))[0]
    : null;
  if (viewing && !owner) notFound();
  const [q, past] = await Promise.all([getQueue(owner?.id ?? me.id, day), owner ? Promise.resolve([]) : pastNotes(me.id, day)]);
  return { day, owner: owner ?? null, q, past };
}
