import NextAuth, { type DefaultSession } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { authConfig, type Role } from "./auth.config";
import { db, users } from "@/db";

declare module "next-auth" {
  interface User {
    role: Role;
  }
  interface Session {
    user: { id: string; role: Role } & DefaultSession["user"];
  }
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: { email: {}, password: {} },
      async authorize(credentials) {
        const email = String(credentials?.email ?? "")
          .trim()
          .toLowerCase();
        const password = String(credentials?.password ?? "");
        if (!email || !password) return null;

        const [u] = await db.select().from(users).where(eq(users.email, email)).limit(1);
        if (!u || !u.isActive || !u.passwordHash) return null;
        if (!(await bcrypt.compare(password, u.passwordHash))) return null;

        return { id: String(u.id), name: u.name, email: u.email, role: u.role };
      },
    }),
  ],
});
