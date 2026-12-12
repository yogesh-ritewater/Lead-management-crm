"use server";

import { and, asc, eq } from "drizzle-orm";
import { db, users } from "@/db";
import { requireUser } from "@/lib/dal";
import { notesRange } from "@/lib/dashboard/service";
import { istDate } from "@/lib/day";

const DAYS = 10;

const shift = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export async function loadNotesPage(sp: { day?: string; user?: string }) {
  await requireUser("manager", "admin");
  const today = istDate();
  // "day" = the newest day shown; the 9 days before it come below.
  const to = sp.day && /^\d{4}-\d{2}-\d{2}$/.test(sp.day) && sp.day <= today ? sp.day : today;
  const from = shift(to, -(DAYS - 1));
  const userId = Number(sp.user) || null;
  const [list, tcs] = await Promise.all([
    notesRange(from, to, userId),
    db.select({ id: users.id, name: users.name }).from(users)
      .where(and(eq(users.role, "telecaller"), eq(users.isActive, true))).orderBy(asc(users.name)),
  ]);
  return { today, list, tcs };
}
