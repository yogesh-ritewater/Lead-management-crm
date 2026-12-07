"use server";

import { AuthError } from "next-auth";
import { signIn, signOut } from "@/auth";

export async function login(_prev: string | undefined, form: FormData): Promise<string | undefined> {
  try {
    await signIn("credentials", {
      email: form.get("email"),
      password: form.get("password"),
      redirectTo: "/",
    });
  } catch (e) {
    if (e instanceof AuthError) return "Wrong email or password, or the account is switched off.";
    throw e; // the redirect after a successful sign-in is thrown too
  }
}

export async function logout() {
  await signOut({ redirectTo: "/login" });
}
