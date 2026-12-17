// The appointments booked on a day, in SolarOps' tasks template (GET /api/appointments/booked?day=YYYY-MM-DD).
import { bookedCsv, isDay } from "@/lib/appointments/booked";
import { requireUser } from "@/lib/dal";
import { istDate } from "@/lib/day";

export async function bookedAppointmentsCsv(req: Request) {
  await requireUser("manager", "admin");
  const d = new URL(req.url).searchParams.get("day") ?? undefined;
  const file = await bookedCsv(isDay(d) ? d! : istDate());
  return new Response(file.csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${file.fileName}"`,
      "Cache-Control": "no-store",
    },
  });
}
