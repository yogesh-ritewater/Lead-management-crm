"use server";

import { addLead, type AddLeadResult } from "@/lib/leads/add";
import { requireUser } from "@/lib/dal";

export type AddLeadState = AddLeadResult | null;

const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function addLeadAction(_p: AddLeadState, f: FormData): Promise<AddLeadState> {
  const me = await requireUser("manager", "admin");
  const withAppt = f.get("withAppt") === "on";
  return addLead(
    {
      mobile: s(f, "mobile"),
      name: s(f, "name"),
      stateId: Number(s(f, "stateId")),
      districtId: Number(s(f, "districtId")) || null,
      address: s(f, "address"),
      leadSource: s(f, "leadSource"),
      sourceEmployee: s(f, "sourceEmployee"),
      segment: s(f, "segment"),
      units: s(f, "units"),
      bill: s(f, "bill"),
      leadDate: s(f, "leadDate") || undefined,
      remarks: s(f, "remarks"),
      appointment: withAppt
        ? { date: s(f, "apptDate"), slot: s(f, "slot"), segment: s(f, "segment"), address: s(f, "address") }
        : null,
    },
    me,
  );
}
