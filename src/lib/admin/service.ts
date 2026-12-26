// Admin: user accounts and the dropdown lists (spec section 3 and the hand-over admin guide).
import bcrypt from "bcryptjs";
import { asc, eq, sql } from "drizzle-orm";
import { isVL } from "@/lib/import/normalize";
import { callerPresence, dailyStats, db, lookupValues, telecallerDistricts, users } from "@/db";

export class AdminError extends Error {}

const ROLES = ["admin", "manager", "telecaller"] as const;
type Role = (typeof ROLES)[number];

/** The access picked in the Users page: a role, or "manager_view" = a Calling Manager who can't assign leads. */
function readAccess(v: string): { role: Role; canAssign: boolean } {
  if (v === "manager_view") return { role: "manager", canAssign: false };
  if (!ROLES.includes(v as Role)) throw new AdminError("Choose a role.");
  return { role: v as Role, canAssign: true };
}

/** When the user was last in the CRM: the last page report, or a telecaller's last saved call. null = never seen. */
const lastActive = sql`greatest(${callerPresence.seenAt}, (select max(c.called_at) from calls c where c.user_id = "users"."id"))`;

export async function listUsers() {
  return db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      canAssign: users.canAssign,
      phone: users.phone,
      isActive: users.isActive,
      dailyTarget: users.dailyTarget,
      lastActiveAt: sql<string | null>`to_char(${lastActive} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`,
      idleSec: sql<number | null>`extract(epoch from now() - ${lastActive})::int`, // by the server's clock
      canLogIn: sql<boolean>`${users.passwordHash} is not null`,
      openLeads: sql<number>`(select count(*) from leads l where l.owner_id = "users"."id"
        and l.status in ('New', 'In progress', 'Callback scheduled', 'Appointment booked'))`.mapWith(Number),
    })
    .from(users)
    .leftJoin(callerPresence, eq(callerPresence.userId, users.id))
    .orderBy(asc(users.role), asc(users.name));
}

function checkPassword(p: string) {
  if (p.length < 8) throw new AdminError("The password must be at least 8 characters.");
}

export async function addUser(input: { name: string; email: string; role: string; phone: string | null; password: string }) {
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  if (!name) throw new AdminError("Enter the name.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AdminError("Enter a valid email.");
  const access = readAccess(input.role);
  checkPassword(input.password);
  const [dup] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (dup) throw new AdminError("A user with this email already exists.");
  await db.insert(users).values({
    name,
    email,
    ...access,
    phone: input.phone,
    passwordHash: await bcrypt.hash(input.password, 10),
  });
}

export async function setActive(userId: number, isActive: boolean, meId: number) {
  if (userId === meId && !isActive) throw new AdminError("You can't switch off your own account.");
  await db.update(users).set({ isActive }).where(eq(users.id, userId));
}

/** Changes a user's access. The admin confirms it with their own password. */
export async function setRole(userId: number, role: string, meId: number, myPassword: string) {
  const access = readAccess(role);
  if (userId === meId) throw new AdminError("You can't change your own role.");
  const [me] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, meId));
  if (!me?.hash || typeof myPassword !== "string" || !(await bcrypt.compare(myPassword, me.hash))) throw new AdminError("Wrong password. The role was not changed.");
  await db.update(users).set(access).where(eq(users.id, userId));
}

/**
 * Deletes an account for good. Only one with no work in the app: a lead, call, appointment, import or history
 * entry that names them keeps them, so the record stays true. Those accounts are switched off instead.
 */
export async function deleteUser(userId: number, meId: number) {
  if (userId === meId) throw new AdminError("You can't delete your own account.");
  try {
    await db.transaction(async (tx) => {
      // Settings that belong only to the account go with it.
      await tx.delete(telecallerDistricts).where(eq(telecallerDistricts.userId, userId));
      await tx.delete(callerPresence).where(eq(callerPresence.userId, userId));
      await tx.delete(dailyStats).where(eq(dailyStats.userId, userId));
      await tx.delete(users).where(eq(users.id, userId));
    });
  } catch (e) {
    const code = (e as { code?: string; cause?: { code?: string } }).code ?? (e as { cause?: { code?: string } }).cause?.code;
    if (code === "23503")
      throw new AdminError("This user has leads, calls or history in the app, so the account can't be deleted. Switch it off instead.");
    throw e;
  }
}

export async function resetPassword(userId: number, password: string) {
  checkPassword(password);
  await db.update(users).set({ passwordHash: await bcrypt.hash(password, 10) }).where(eq(users.id, userId));
}

/** Names shown for the lists the app uses. */
export const LIST_LABELS: Record<string, string> = {
  lead_source: "Lead source",
  segment: "Segment",
  time_slot: "Appointment time slot",
  outcome_reason_not_interested: "Reason: not interested",
  outcome_reason_not_eligible: "Reason: not eligible",
};

export async function listLookups() {
  const rows = await db
    .select()
    .from(lookupValues)
    .orderBy(asc(lookupValues.list), asc(lookupValues.sortOrder), asc(lookupValues.value));
  const lists = new Map<string, typeof rows>();
  for (const k of Object.keys(LIST_LABELS)) lists.set(k, []);
  // VL is Inbound, so it is no longer a lead source of its own.
  for (const r of rows.filter((x) => !(x.list === "lead_source" && isVL(x.value)))) (lists.get(r.list) ?? lists.set(r.list, []).get(r.list)!).push(r);
  return [...lists.entries()].map(([list, values]) => ({ list, label: LIST_LABELS[list] ?? list, values }));
}

export async function addLookup(list: string, value: string) {
  const v = value.trim();
  if (!v) throw new AdminError("Enter a value.");
  if (!/^[a-z_]+$/.test(list)) throw new AdminError("Unknown list.");
  const [max] = await db
    .select({ n: sql<number>`coalesce(max(${lookupValues.sortOrder}), 0)`.mapWith(Number) })
    .from(lookupValues)
    .where(eq(lookupValues.list, list));
  const added = await db
    .insert(lookupValues)
    .values({ list, value: v, sortOrder: max.n + 1 })
    .onConflictDoNothing()
    .returning({ id: lookupValues.id });
  if (!added.length) throw new AdminError(`"${v}" is already in this list. Switch it back on instead.`);
}

/** Values are switched off rather than deleted, so old calls keep their wording. */
export async function setLookupActive(id: number, isActive: boolean) {
  await db.update(lookupValues).set({ isActive }).where(eq(lookupValues.id, id));
}
