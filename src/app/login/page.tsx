import type { Metadata } from "next";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in · Rite Solar Lead CRM" };

export default function LoginPage() {
  return (
    <main className="mx-auto w-full max-w-sm px-6 py-20">
      <h1 className="text-2xl font-semibold">Rite Solar Lead CRM</h1>
      <p className="mt-1 text-sm text-zinc-500">Sign in with your work email.</p>
      <LoginForm />
    </main>
  );
}
