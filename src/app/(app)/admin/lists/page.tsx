import { useServerData } from "@/router";
import { Suspense } from "react";
import { PageTitle } from "@/components/ui";
import { AddLookupForm, LookupToggle } from "../forms";
import { PageSkeleton } from "@/components/page-skeleton";
import { loadListsPage } from "./page.data";

const TITLE = "Dropdown lists · Rite Solar Lead CRM";

export default function ListsPage() {
  return (
    <main className="mx-auto w-full max-w-7xl px-6 pb-6">
      <title>{TITLE}</title>
      <Suspense fallback={<PageSkeleton />}>
        <Body />
      </Suspense>
    </main>
  );
}

function Body() {
  const { lists } = useServerData(loadListsPage);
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
