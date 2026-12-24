// Data access layer: the one place pages and actions get the signed-in user.
// Always check here on the server, never rely only on hidden buttons (spec §11).
import { eq } from "drizzle-orm";
import { redirect } from "@/server/request";
import { cache } from "@/server/request";
import { auth } from "@/auth";
import type { Role } from "@/auth.config";
import { db, users } from "@/db";

export type CurrentUser = { id: number; name: string; email: string; role: Role; canAssign: boolean };

/**
 * The account is read from the database on each request (once per request), so an admin switching
 * an account off or changing its role takes effect at once, not when the 12-hour session ends.
 */
const currentUser = cache(async (): Promise<CurrentUser | "none" | "off"> => {
  const session = await auth();
  if (!session?.user?.id) return "none";
  const [u] = await db
    .select({ id: users.id, name: users.name, email: users.email, role: users.role, isActive: users.isActive, canAssign: users.canAssign })
    .from(users)
    .where(eq(users.id, Number(session.user.id)));
  if (!u || !u.isActive) return "off";
  return { id: u.id, name: u.name, email: u.email, role: u.role, canAssign: u.role === "admin" || (u.role === "manager" && u.canAssign) };
});

export async function requireUser(...allowed: Role[]): Promise<CurrentUser> {
  const me = await currentUser();
  if (me === "none") redirect("/login");
  if (me === "off") redirect("/account-off"); // signed in, but the account was switched off

  if (allowed.length && !allowed.includes(me.role)) redirect("/");
  return me;
}

/** Admins, and Calling Managers who may give leads to telecallers ("Calling Manager (no assigning)" may not). */
export async function requireAssigner(): Promise<CurrentUser> {
  const me = await requireUser("manager", "admin");
  if (!me.canAssign) redirect("/assign");
  return me;
}
