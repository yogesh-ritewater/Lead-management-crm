// Data access layer: the one place pages and actions get the signed-in user.
// Always check here on the server, never rely only on hidden buttons (spec §11).
import "server-only";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import type { Role } from "@/auth.config";

export type CurrentUser = { id: number; name: string; email: string; role: Role };

export async function requireUser(...allowed: Role[]): Promise<CurrentUser> {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const { id, name, email, role } = session.user;
  if (allowed.length && !allowed.includes(role)) redirect("/");
  return { id: Number(id), name: name ?? "", email: email ?? "", role };
}
