// Downloads one SolarOps export file. Downloading an older export again is the re-export (spec 4.5).
import { exportCsv } from "@/lib/appointments/service";
import { requireUser } from "@/lib/dal";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  await requireUser("manager", "admin");
  const id = Number((await ctx.params).id);
  const file = Number.isInteger(id) ? await exportCsv(id) : null;
  if (!file) return new Response("Export not found", { status: 404 });
  return new Response(file.csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${file.fileName}"`,
      "Cache-Control": "no-store",
    },
  });
}
