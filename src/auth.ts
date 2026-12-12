// Sign-in with email + password, kept in a signed session cookie (12 hours, one working day).
// Replaces next-auth; same rules: the account must exist, be switched on and the password must match.
import { createHmac, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import type { Role } from "./auth.config";
import { db, users } from "@/db";
import { cookies } from "@/server/request";

const COOKIE = "session";
const MAX_AGE = 12 * 60 * 60;

function secret() {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error("AUTH_SECRET is not set (.env)");
  return s;
}
const sign = (payload: string) => createHmac("sha256", secret()).update(payload).digest("base64url");

export type Session = { user: { id: string } };

/** The signed-in user's id from the session cookie, or null. */
export async function auth(): Promise<Session | null> {
  const raw = (await cookies()).get(COOKIE)?.value;
  if (!raw) return null;
  const [payload, sig] = raw.split(".");
  if (!payload || !sig) return null;
  const good = Buffer.from(sign(payload));
  const got = Buffer.from(sig);
  if (good.length !== got.length || !timingSafeEqual(good, got)) return null;
  const { uid, exp } = JSON.parse(Buffer.from(payload, "base64url").toString()) as { uid: number; exp: number };
  if (!uid || Date.now() / 1000 > exp) return null;
  return { user: { id: String(uid) } };
}

export class AuthError extends Error {}

/** Checks email and password; on success sets the session cookie. Throws AuthError when they don't match. */
export async function signIn(emailIn: unknown, passwordIn: unknown) {
  const email = String(emailIn ?? "").trim().toLowerCase();
  const password = String(passwordIn ?? "");
  if (!email || !password) throw new AuthError();
  const [u] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (!u || !u.isActive || !u.passwordHash) throw new AuthError();
  if (!(await bcrypt.compare(password, u.passwordHash))) throw new AuthError();
  const payload = Buffer.from(JSON.stringify({ uid: u.id, role: u.role as Role, exp: Math.floor(Date.now() / 1000) + MAX_AGE })).toString("base64url");
  (await cookies()).set(COOKIE, `${payload}.${sign(payload)}`, { path: "/", maxAge: MAX_AGE, sameSite: "lax", httpOnly: true });
}

export async function signOut() {
  (await cookies()).delete(COOKIE);
}
