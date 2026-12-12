"use server";

import { revalidatePath } from "@/server/request";
import { addReport, BatchError, createBatch, setMasterContacts } from "@/lib/batches/service";
import { requireUser } from "@/lib/dal";

export type FormState = { ok: true; message: string } | { ok: false; error: string } | null;

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim() || null;
const int = (f: FormData, k: string) => {
  const s = str(f, k);
  return s == null ? null : Number(s.replace(/,/g, ""));
};

export async function recordBatch(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireUser("manager", "admin");
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Choose the batch file." };
  try {
    const r = await createBatch(
      {
        districtId: int(form, "districtId"),
        platform: str(form, "platform") ?? "",
        sentOn: str(form, "sentOn") ?? "",
        notes: str(form, "notes"),
        file,
      },
      me.id,
    );
    revalidatePath("/batches");
    const extra = [r.invalid && `${r.invalid} invalid ${r.invalid === 1 ? "number" : "numbers"} skipped`, r.linked && `${r.linked} existing ${r.linked === 1 ? "lead" : "leads"} linked to it`]
      .filter(Boolean)
      .join(" · ");
    return { ok: true, message: `Batch ${r.id} saved with ${r.size.toLocaleString("en-IN")} numbers.${extra ? ` ${extra}.` : ""}` };
  } catch (e) {
    if (e instanceof BatchError) return { ok: false, error: e.message };
    throw e;
  }
}

export async function recordReport(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireUser("manager", "admin");
  const batchId = Number(form.get("batchId"));
  try {
    await addReport(
      {
        batchId,
        receivedOn: str(form, "receivedOn") ?? "",
        fileName: str(form, "fileName"),
        reached: int(form, "reached"),
        leadsReported: int(form, "leadsReported"),
        notes: str(form, "notes"),
      },
      me.id,
    );
    revalidatePath(`/batches/${batchId}`);
    revalidatePath("/batches");
    return { ok: true, message: "Report saved." };
  } catch (e) {
    if (e instanceof BatchError) return { ok: false, error: e.message };
    throw e;
  }
}

export async function updateMasterContacts(districtId: number, value: string) {
  await requireUser("admin");
  const v = value.trim() === "" ? null : Number(value.replace(/,/g, ""));
  try {
    await setMasterContacts(districtId, v);
  } catch (e) {
    if (e instanceof BatchError) return { ok: false as const, error: e.message };
    throw e;
  }
  revalidatePath("/batches");
  return { ok: true as const };
}
