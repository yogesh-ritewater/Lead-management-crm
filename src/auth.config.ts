// Auth.js settings shared by the proxy and the server. No database code here,
// so the proxy stays light; the Credentials provider lives in src/auth.ts.
import type { NextAuthConfig } from "next-auth";

export type Role = "admin" | "manager" | "telecaller";

export const authConfig = {
  pages: { signIn: "/login" },
  session: { strategy: "jwt", maxAge: 12 * 60 * 60 }, // one working day
  providers: [],
  callbacks: {
    // Runs in the proxy: every page except /login needs a signed-in user.
    authorized({ auth, request }) {
      const signedIn = !!auth?.user;
      const onLogin = request.nextUrl.pathname.startsWith("/login");
      if (onLogin) return signedIn ? Response.redirect(new URL("/", request.nextUrl)) : true;
      return signedIn; // false → redirect to /login
    },
    jwt({ token, user }) {
      if (user) {
        token.uid = Number(user.id);
        token.role = user.role;
      }
      return token;
    },
    session({ session, token }) {
      session.user.id = String(token.uid);
      session.user.role = token.role as Role;
      return session;
    },
  },
} satisfies NextAuthConfig;
