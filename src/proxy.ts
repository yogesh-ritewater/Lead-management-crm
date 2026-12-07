// Sends anyone who isn't signed in to /login (see authorized() in auth.config.ts).
import NextAuth from "next-auth";
import { authConfig } from "./auth.config";

export default NextAuth(authConfig).auth;

export const config = {
  // Everything except Auth.js routes, Next.js internals and static files.
  matcher: ["/((?!api/auth|api/cron|_next/static|_next/image|favicon.ico|.*\.(?:png|jpg|svg|ico)$).*)"],
};
