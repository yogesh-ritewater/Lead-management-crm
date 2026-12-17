"use server";

import { bookedOn, isDay, taskRow } from "@/lib/appointments/booked";
import { requireUser } from "@/lib/dal";
import { istDate } from "@/lib/day";
import { appointmentCounts } from "@/lib/appointments/service";

export async function loadBookedPage({ day: dayParam }: { day?: string }) {
  await requireUser("manager", "admin");
  const today = istDate();
  const day = isDay(dayParam) ? dayParam! : today;
  const [rows, counts, booked] = await Promise.all([bookedOn(day), appointmentCounts(today), bookedOn(today)]);
  return {
    counts,
    booked: booked.length,
    today,
    day,
    rows: rows.map((r) => ({
      id: r.id,
      leadId: r.leadId,
      name: r.name,
      mobile: r.mobile,
      apptDate: r.apptDate,
      slot: r.slot,
      district: r.district,
      telecaller: r.telecaller,
      status: r.status,
      bookedAt: r.bookedAt,
      task: taskRow(r),
    })),
  };
}
