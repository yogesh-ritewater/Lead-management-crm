"use server";

import { AuthError, signIn, signOut } from "@/auth";
import { redirect } from "@/server/request";

export async function login(_prev: string | undefined, form: FormData): Promise<string | undefined> {
  try {
    await signIn(form.get("email"), form.get("password"));
  } catch (e) {
    if (e instanceof AuthError) return "Wrong email or password, or the account is switched off.";
    throw e;
  }
  redirect("/");
}

export async function logout() {
  await signOut();
  redirect("/login");
}
