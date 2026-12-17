"use server";

import { bookedOn, isDay, taskRow } from "@/lib/appointments/booked";
import { requireUser } from "@/lib/dal";
import { istDate } from "@/lib/day";

export async function loadBookedPage({ day: dayParam }: { day?: string }) {
  await requireUser("manager", "admin");
  const today = istDate();
  const day = isDay(dayParam) ? dayParam! : today;
  const rows = await bookedOn(day);
  return {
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
