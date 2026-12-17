"use server";

import { bookedOn } from "@/lib/appointments/booked";
import { asc, eq } from "drizzle-orm";
import { db, users } from "@/db";
import { APPT_TABS, appointmentCounts, listAppointments, listExports, type ApptTab } from "@/lib/appointments/service";
import { requireUser } from "@/lib/dal";
import { istDate } from "@/lib/day";

const isDay = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

export async function loadAppointmentsPage(sp: { tab?: string; user?: string; from?: string; to?: string }) {
  await requireUser("manager", "admin");
  const raw = sp.tab;
  const tab: ApptTab = APPT_TABS.some((t) => t.key === raw) ? (raw as ApptTab) : "export";
  const tcs = await db.select({ id: users.id, name: users.name }).from(users).where(eq(users.role, "telecaller")).orderBy(asc(users.name));
  const user = tcs.find((t) => t.id === Number(sp.user)) ?? null;
  // Date filter: appointment date from / to. Either box can stay empty.
  const range = { from: isDay(sp.from), to: isDay(sp.to) };
  const filtered = Boolean(user || range.from || range.to);
  const counts = await appointmentCounts(istDate(), user?.id, range);
  // The export button sends every appointment waiting, whatever the filters, so its count ignores them.
  const all = filtered ? await appointmentCounts(istDate()) : counts;
  const rows = tab === "files" ? [] : await listAppointments(tab, istDate(), user?.id, range);
  const booked = (await bookedOn(istDate())).length;
  return { tab, tcs, user, range, filtered, counts, all, rows, booked };
}

export async function loadAppointmentExports() {
  await requireUser("manager", "admin");
  return listExports();
}
