import type { Metadata } from "next";
import { logout } from "@/app/login/actions";

export const metadata: Metadata = { title: "Account switched off · Rite Solar Lead CRM" };

export default function AccountOffPage() {
  return (
    <main className="mx-auto w-full max-w-sm px-6 py-20">
      <h1 className="text-2xl font-semibold">Account switched off</h1>
      <p className="mt-2 text-sm text-zinc-500">Ask the admin to switch your account back on.</p>
      <form action={logout} className="mt-6">
        <button className="btn-ghost">
          Sign out
        </button>
      </form>
    </main>
  );
}
