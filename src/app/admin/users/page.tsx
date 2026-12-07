import type { Metadata } from "next";
import { Suspense } from "react";
import { AppHeader } from "@/components/app-header";
import { PageTitle, tableWrap, tbodyCls, td, th, theadCls } from "@/components/ui";
import { listUsers } from "@/lib/admin/service";
import { requireUser } from "@/lib/dal";
import { AddUserForm, UserControls } from "../forms";

export const metadata: Metadata = { title: "Users · Rite Solar Lead CRM" };

export default function UsersPage() {
  return (
    <main className="mx-auto w-full max-w-7xl p-6">
      <Suspense fallback={<div className="h-10" />}>
        <AppHeader />
      </Suspense>
      <Suspense fallback={<p className="mt-6 text-sm text-zinc-500">Loading…</p>}>
        <Body />
      </Suspense>
    </main>
  );
}

const ROLE = { admin: "Admin", manager: "Calling Manager", telecaller: "Telecaller" } as const;

async function Body() {
  const me = await requireUser("admin");
  const list = await listUsers();
  return (
    <>
      <PageTitle title="Users" />
      <details className="mt-4 rounded-xl border border-zinc-200 bg-white shadow-sm p-4 dark:border-zinc-800">
        <summary className="cursor-pointer text-sm font-medium">Add a user</summary>
        <div className="mt-4">
          <AddUserForm />
        </div>
      </details>
      <div className={`mt-4 ${tableWrap}`}>
        <table className="w-full text-sm">
          <thead className={theadCls}>
            <tr>
              {["Name", "Email", "Role", "Phone", "Daily target", "Open leads", "Status", ""].map((h, i) => (
                <th key={i} className={th}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className={tbodyCls}>
            {list.map((u) => (
              <tr key={u.id} className={u.isActive ? "" : "text-zinc-400"}>
                <td className={td}>{u.name}</td>
                <td className={td}>{u.email}</td>
                <td className={td}>{ROLE[u.role]}</td>
                <td className={td}>{u.phone ?? "—"}</td>
                <td className={`${td} tabular-nums`}>{u.role === "telecaller" ? u.dailyTarget : ""}</td>
                <td className={`${td} tabular-nums`}>
                  {u.openLeads || ""}
                  {!u.isActive && u.openLeads > 0 && <div className="text-xs text-red-600">Reassign these leads</div>}
                </td>
                <td className={td}>{!u.isActive ? "Switched off" : u.canLogIn ? "Active" : "No password yet"}</td>
                <td className={td}>
                  <UserControls id={u.id} role={u.role} isActive={u.isActive} self={u.id === me.id} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
