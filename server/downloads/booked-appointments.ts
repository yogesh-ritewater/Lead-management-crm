// The appointments booked on a day (or days), in SolarOps' tasks template (GET /api/appointments/booked?day=YYYY-MM-DD[&to=YYYY-MM-DD]).
import { bookedCsv, isDay } from "@/lib/appointments/booked";
import { requireUser } from "@/lib/dal";
import { istDate } from "@/lib/day";

export async function bookedAppointmentsCsv(req: Request) {
  await requireUser("manager", "admin");
  const sp = new URL(req.url).searchParams;
  const d = sp.get("day") ?? undefined;
  const to = sp.get("to") ?? undefined; // ?day=FROM&to=TO for several days (the Last 5 days tab)
  const from = isDay(d) ? d! : istDate();
  const file = await bookedCsv(from, isDay(to) && to! >= from ? to! : from);
  return new Response(file.csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${file.fileName}"`,
      "Cache-Control": "no-store",
    },
  });
}
