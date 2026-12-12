"use server";

import { revalidatePath } from "@/server/request";
import { addLookup, addUser, AdminError, deleteUser, resetPassword, setActive, setLookupActive, setRole } from "@/lib/admin/service";
import { requireUser } from "@/lib/dal";

export type AdminState = { ok: true; message: string } | { ok: false; error: string } | null;

async function run(fn: () => Promise<void>, message: string, page: string): Promise<AdminState> {
  try {
    await fn();
  } catch (e) {
    if (e instanceof AdminError) return { ok: false, error: e.message };
    throw e;
  }
  revalidatePath(page);
  return { ok: true, message };
}

const s = (f: FormData, k: string) => String(f.get(k) ?? "");

export async function addUserAction(_p: AdminState, f: FormData): Promise<AdminState> {
  await requireUser("admin");
  return run(
    () => addUser({ name: s(f, "name"), email: s(f, "email"), role: s(f, "role"), phone: s(f, "phone").trim() || null, password: s(f, "password") }),
    `${s(f, "name").trim()} added. They can sign in now.`,
    "/admin/users",
  );
}

export async function setActiveAction(userId: number, isActive: boolean): Promise<AdminState> {
  const me = await requireUser("admin");
  return run(() => setActive(userId, isActive, me.id), isActive ? "Account switched on." : "Account switched off.", "/admin/users");
}

export async function deleteUserAction(userId: number): Promise<AdminState> {
  const me = await requireUser("admin");
  return run(() => deleteUser(userId, me.id), "User deleted.", "/admin/users");
}

export async function setRoleAction(userId: number, role: string): Promise<AdminState> {
  const me = await requireUser("admin");
  return run(() => setRole(userId, role, me.id), "Role changed.", "/admin/users");
}

export async function resetPasswordAction(userId: number, password: string): Promise<AdminState> {
  await requireUser("admin");
  return run(() => resetPassword(userId, password), "Password changed. Give it to the user in person.", "/admin/users");
}

export async function addLookupAction(_p: AdminState, f: FormData): Promise<AdminState> {
  await requireUser("admin");
  return run(() => addLookup(s(f, "list"), s(f, "value")), `"${s(f, "value").trim()}" added.`, "/admin/lists");
}

export async function setLookupActiveAction(id: number, isActive: boolean) {
  await requireUser("admin");
  await setLookupActive(id, isActive);
  revalidatePath("/admin/lists");
}
