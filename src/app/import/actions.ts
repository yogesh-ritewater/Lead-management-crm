"use server";

import { revalidatePath } from "next/cache";
import { linkLeadsToBatches } from "@/lib/batches/service";
import { requireUser } from "@/lib/dal";
import { syncConfigured, syncImport, syncPending, type SyncResult } from "@/lib/gsheet/sync";
import { ImportFileError } from "@/lib/import/read-file";
import { analyzeFile, commitFile, type Analysis, type CommitResult } from "@/lib/import/service";

const PREVIEW_ROWS = 100;

export type PreviewState =
  | { ok: true; preview: Omit<Analysis, "fresh"> & { freshCount: number; fresh: Analysis["fresh"] } }
  | { ok: false; error: string };

function readForm(form: FormData) {
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) throw new ImportFileError("Choose a lead file first.");
  const source = String(form.get("source") ?? "").trim() || null;
  return { file, source };
}

/** Step 1: check the file and show what would happen. Nothing is saved. */
export async function previewImport(form: FormData): Promise<PreviewState> {
  await requireUser("manager", "admin");
  try {
    const { file, source } = readForm(form);
    const a = await analyzeFile(file, source);
    return {
      ok: true,
      preview: {
        ...a,
        freshCount: a.fresh.length,
        fresh: a.fresh.slice(0, PREVIEW_ROWS),
        duplicates: a.duplicates.slice(0, PREVIEW_ROWS * 5),
        invalid: a.invalid.slice(0, PREVIEW_ROWS * 5),
      },
    };
  } catch (e) {
    if (e instanceof ImportFileError) return { ok: false, error: e.message };
    throw e;
  }
}

/** sheet: the Google Sheet sync of the new batch; null when the sync is not set up. */
export type CommitState = { ok: true; result: CommitResult; sheet: SyncResult | null } | { ok: false; error: string };

/** Step 2: save only the new leads. The file is checked again, so the result is always current. */
export async function saveImport(form: FormData): Promise<CommitState> {
  const me = await requireUser("manager", "admin");
  try {
    const { file, source } = readForm(form);
    const result = await commitFile(file, source, me.id);
    await linkLeadsToBatches(); // new leads whose numbers were in a calling batch
    // The new leads go into the Google Sheet too, so it keeps holding every lead.
    const sheet = syncConfigured() ? await syncImport(result.importId, me.id) : null;
    revalidatePath("/import");
    return { ok: true, result, sheet };
  } catch (e) {
    if (e instanceof ImportFileError) return { ok: false, error: e.message };
    throw e;
  }
}

/** Adds one batch (or every batch not yet there) to the Google Sheet: the retry after a failed sync. */
export async function syncToSheet(importId: number | "all"): Promise<SyncResult[]> {
  const me = await requireUser("manager", "admin");
  const out = importId === "all" ? await syncPending(me.id) : [await syncImport(importId, me.id)];
  revalidatePath("/import");
  return out;
}
