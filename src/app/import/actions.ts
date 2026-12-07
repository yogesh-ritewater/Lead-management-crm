"use server";

import { revalidatePath } from "next/cache";
import { linkLeadsToBatches } from "@/lib/batches/service";
import { requireUser } from "@/lib/dal";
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

export type CommitState = { ok: true; result: CommitResult } | { ok: false; error: string };

/** Step 2: save only the new leads. The file is checked again, so the result is always current. */
export async function saveImport(form: FormData): Promise<CommitState> {
  const me = await requireUser("manager", "admin");
  try {
    const { file, source } = readForm(form);
    const result = await commitFile(file, source, me.id);
    await linkLeadsToBatches(); // new leads whose numbers were in a calling batch
    revalidatePath("/import");
    return { ok: true, result };
  } catch (e) {
    if (e instanceof ImportFileError) return { ok: false, error: e.message };
    throw e;
  }
}
