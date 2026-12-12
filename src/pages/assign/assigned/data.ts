"use server";

import { and, asc, eq } from "drizzle-orm";
import { db, users } from "@/db";
import { isDay } from "@/lib/assign/rules";
import { assignedOn } from "@/lib/assign/service";
import { requireUser } from "@/lib/dal";
import { istDate } from "@/lib/day";

export async function loadAssignedPage({ day: dayParam, user, page: pageParam, perPage }: { day?: string; user?: string; page?: string; perPage: number }) {
  await requireUser("manager", "admin");
  const today = istDate();
  const day = isDay(dayParam) && dayParam <= today ? dayParam : today;
  const userId = Number(user) || null;
  const page = Math.max(1, Math.floor(Number(pageParam)) || 1);

  const [{ rows, perPerson, total }, tcs] = await Promise.all([
    assignedOn(day, userId, page, perPage),
    db
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(and(eq(users.role, "telecaller")))
      .orderBy(asc(users.name)),
  ]);
  return { today, day, userId, page, rows, perPerson, total, tcs };
}
