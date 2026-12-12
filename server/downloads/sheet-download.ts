// Leads page → "⬇ RC Lead Tracker" / "⬇ Archive sheet": the Google Sheet rebuilt from the CRM, as .xlsx.
import { requireUser } from "@/lib/dal";
import { isSheetKey, sheetXlsx } from "@/lib/sheet-export/service";

// Building the files takes ~15–20 s for 50,000 leads.
export const maxDuration = 120;

export async function sheetDownload(req: Request) {
  await requireUser("manager", "admin");
  const key = new URL(req.url).searchParams.get("sheet");
  if (!isSheetKey(key)) return new Response("Unknown sheet", { status: 400 });
  const { buf, file } = await sheetXlsx(key);
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${file}"`,
      "Cache-Control": "no-store",
    },
  });
}
