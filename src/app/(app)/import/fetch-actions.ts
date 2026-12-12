"use server";

import { revalidatePath } from "@/server/request";
import { requireUser } from "@/lib/dal";
import { applyFetch, type FetchPlan, planFetch } from "@/lib/gsheet/fetch";
import { readSheetBuffer } from "@/lib/gsheet/rows";

export type FetchSummary = {
  rows: number;
  changed: number;
  fresh: number;
  keptCrm: number;
  skipped: number;
  byField: [string, number][];
  sample: { row: number; leadId: number | null; mobile: string; what: string }[];
};
export type FetchState = { ok: true; summary: FetchSummary; applied?: { updated: number; added: number } } | { ok: false; error: string };

function summarize(p: FetchPlan): FetchSummary {
  const changed = p.updates.filter((u) => u.changes.length);
  const byField = new Map<string, number>();
  for (const u of changed) for (const x of u.changes) byField.set(x.field, (byField.get(x.field) ?? 0) + 1);
  return {
    rows: p.rows,
    changed: changed.length,
    fresh: p.fresh.length,
    keptCrm: p.keptCrm.length,
    skipped: p.skipped.length,
    byField: [...byField],
    sample: [
      ...changed.slice(0, 40).map((u) => ({ row: u.row, leadId: u.leadId, mobile: u.mobile, what: u.changes.map((x) => `${x.field}: ${x.from ? `${x.from} → ` : ""}${x.to}`).join(" · ") })),
      ...p.fresh.slice(0, 10).map((f) => ({ row: f.row, leadId: null, mobile: f.mobile ?? "", what: `New lead · ${f.values.consumerName ?? ""} · ${f.values.status}` })),
      ...p.keptCrm.slice(0, 10).map((k) => ({ row: k.row, leadId: k.leadId, mobile: k.mobile, what: `Kept the CRM's call of ${k.crmCall} (sheet: ${k.sheet})` })),
    ],
  };
}

/** Reads the uploaded download of "RS Maha Leads" and lists what would change. form "apply" = "1": also writes it. */
export async function fetchFromSheet(form: FormData): Promise<FetchState> {
  const me = await requireUser("manager", "admin");
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Choose the downloaded sheet (.xlsx) first." };
  const apply = form.get("apply") === "1";
  try {
    const plan = await planFetch(await readSheetBuffer(Buffer.from(await file.arrayBuffer()), file.name));
    if (!apply) return { ok: true, summary: summarize(plan) };
    const r = await applyFetch(plan, me.id, `${file.name}, by ${me.name}`);
    revalidatePath("/", "layout");
    return { ok: true, summary: summarize(plan), applied: { updated: r.updated, added: r.added } };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
