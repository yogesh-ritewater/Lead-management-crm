"use server";

import { AdminError } from "@/lib/admin/service";
import { addDistricts, addState, deleteDistrict, deleteState, renameState, setAliases, setStateActive } from "@/lib/admin/states";
import { requireUser } from "@/lib/dal";

export type StateFormResult = { ok: true; message: string; stateId?: number } | { ok: false; error: string } | null;

async function run(fn: () => Promise<{ message: string; stateId?: number }>): Promise<StateFormResult> {
  await requireUser("admin");
  try {
    const r = await fn();
    return { ok: true, ...r };
  } catch (e) {
    if (e instanceof AdminError) return { ok: false, error: e.message };
    throw e;
  }
}

const s = (f: FormData, k: string) => String(f.get(k) ?? "");

export async function addStateAction(_p: StateFormResult, f: FormData): Promise<StateFormResult> {
  return run(async () => {
    const id = await addState(s(f, "name"), s(f, "code"));
    return { message: `${s(f, "name").trim()} added. Now add its districts.`, stateId: id };
  });
}

export async function setStateActiveAction(stateId: number, isActive: boolean): Promise<StateFormResult> {
  return run(async () => {
    await setStateActive(stateId, isActive);
    return { message: isActive ? "State switched on." : "State switched off: it no longer shows in the state picker." };
  });
}

export async function renameStateAction(stateId: number, name: string): Promise<StateFormResult> {
  return run(async () => {
    await renameState(stateId, name);
    return { message: "Name saved." };
  });
}

export async function deleteStateAction(stateId: number): Promise<StateFormResult> {
  return run(async () => {
    await deleteState(stateId);
    return { message: "State deleted." };
  });
}

export async function addDistrictsAction(_p: StateFormResult, f: FormData): Promise<StateFormResult> {
  return run(async () => {
    const r = await addDistricts(Number(f.get("stateId")), s(f, "districts"));
    return { message: `${r.added} district${r.added === 1 ? "" : "s"} added${r.skipped ? `, ${r.skipped} already there or not valid` : ""}.` };
  });
}

export async function setAliasesAction(districtId: number, text: string): Promise<StateFormResult> {
  return run(async () => {
    await setAliases(districtId, text);
    return { message: "Saved." };
  });
}

export async function deleteDistrictAction(districtId: number): Promise<StateFormResult> {
  return run(async () => {
    await deleteDistrict(districtId);
    return { message: "District removed." };
  });
}
