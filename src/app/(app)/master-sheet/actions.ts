"use server";

import { revalidatePath } from "@/server/request";
import { linkLeadsToBatches } from "@/lib/batches/service";
import { requireUser } from "@/lib/dal";
import { syncConfigured, syncImport, type SyncResult } from "@/lib/gsheet/sync";
import { ImportFileError } from "@/lib/import/read-file";
import { commitFile, type CommitResult } from "@/lib/import/service";
import { currentStateId } from "@/lib/state";
import { buildMasterSheet, masterSheetFileName, masterSheetXlsx, readMasterForm, type MasterSheet } from "@/lib/master-sheet/service";

const PREVIEW_ROWS = 100;

export type MasterPreview =
  | { ok: true; m: MasterSheet & { freshCount: number; inCrmCount: number; unreadableCount: number } }
  | { ok: false; error: string };

/** Step 1: read the raw exports and show the master-sheet rows. Nothing is saved. */
export async function previewMasterSheet(form: FormData): Promise<MasterPreview> {
  await requireUser("manager", "admin");
  try {
    const { files, source } = readMasterForm(form);
    const m = await buildMasterSheet(files, source);
    return {
      ok: true,
      m: {
        ...m,
        fresh: m.fresh.slice(0, PREVIEW_ROWS),
        freshCount: m.fresh.length,
        inCrm: m.inCrm.slice(0, PREVIEW_ROWS),
        inCrmCount: m.inCrm.length,
        unreadable: m.unreadable.slice(0, PREVIEW_ROWS),
        unreadableCount: m.unreadable.length,
      },
    };
  } catch (e) {
    if (e instanceof ImportFileError) return { ok: false, error: e.message };
    throw e;
  }
}

/** sheet: the Google Sheet sync of the new batch; null when the sync is not set up. */
export type MasterImportState = { ok: true; result: CommitResult; sheet: SyncResult | null } | { ok: false; error: string };

/** Step 2 (optional): import the master sheet's new leads, exactly as if its file were uploaded on Import leads. */
export async function importMasterSheet(form: FormData): Promise<MasterImportState> {
  const me = await requireUser("manager", "admin");
  try {
    const { files, source } = readMasterForm(form);
    const m = await buildMasterSheet(files, source);
    if (!m.fresh.length) return { ok: false, error: "There are no new leads to import." };
    const stateId = await currentStateId();
    if (!stateId) return { ok: false, error: "Choose the state at the top of the page first: the leads are saved into it." };
    const file = new File([new Uint8Array(await masterSheetXlsx(m))], masterSheetFileName());
    const result = await commitFile(file, null, me.id, stateId);
    await linkLeadsToBatches();
    const sheet = syncConfigured() ? await syncImport(result.importId, me.id) : null;
    revalidatePath("/import");
    return { ok: true, result, sheet };
  } catch (e) {
    if (e instanceof ImportFileError) return { ok: false, error: e.message };
    throw e;
  }
}
