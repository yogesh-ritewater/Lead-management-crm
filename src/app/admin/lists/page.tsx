import type { Metadata } from "next";
import { Suspense } from "react";
import { AppHeader } from "@/components/app-header";
import { PageTitle } from "@/components/ui";
import { listLookups } from "@/lib/admin/service";
import { requireUser } from "@/lib/dal";
import { AddLookupForm, LookupToggle } from "../forms";

export const metadata: Metadata = { title: "Dropdown lists · Rite Solar Lead CRM" };

export default function ListsPage() {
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

async function Body() {
  await requireUser("admin");
  const lists = await listLookups();
  return (
    <>
      <PageTitle title="Dropdown lists" sub="Switched-off values no longer appear in forms; old records keep them." />
      <div className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {lists.map((l) => (
          <section key={l.list} className="rounded-2xl border border-zinc-100 bg-white shadow-sm p-4 dark:border-zinc-800">
            <h2 className="mb-2 font-semibold">{l.label}</h2>
            <ul className="space-y-1 text-sm">
              {l.values.map((v) => (
                <li key={v.id} className="flex items-center justify-between gap-2">
                  <span className={v.isActive ? "" : "text-zinc-400 line-through"}>{v.value}</span>
                  <LookupToggle id={v.id} isActive={v.isActive} />
                </li>
              ))}
            </ul>
            <AddLookupForm list={l.list} />
          </section>
        ))}
      </div>
    </>
  );
}
