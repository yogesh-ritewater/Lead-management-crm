import type { Metadata } from "next";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in · Rite Solar Lead CRM" };

export default function LoginPage() {
  return (
    <main className="flex flex-1 items-center justify-center bg-gradient-to-b from-blue-50 to-white px-6 py-16">
      <div className="w-full max-w-sm rounded-2xl border border-zinc-200 border-t-4 border-t-brand bg-white p-8 shadow-lg shadow-blue-900/5">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand text-lg font-bold text-white">R</span>
          <div>
            <h1 className="text-xl font-semibold">Rite Solar Lead CRM</h1>
            <p className="text-sm text-zinc-500">Sign in with your work email.</p>
          </div>
        </div>
        <LoginForm />
      </div>
    </main>
  );
}
