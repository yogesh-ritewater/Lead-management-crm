// Downloads the master sheet (.xlsx) made from the raw export files posted with the form.
import { requireUser } from "@/lib/dal";
import { ImportFileError } from "@/lib/import/read-file";
import { buildMasterSheet, masterSheetFileName, masterSheetXlsx, readMasterForm } from "@/lib/master-sheet/service";

export async function masterSheetDownload(req: Request) {
  await requireUser("manager", "admin");
  try {
    const { files, source } = readMasterForm(await req.formData());
    const xlsx = await masterSheetXlsx(await buildMasterSheet(files, source));
    return new Response(new Uint8Array(xlsx), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${masterSheetFileName()}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    if (e instanceof ImportFileError) return new Response(e.message, { status: 400 });
    throw e;
  }
}
