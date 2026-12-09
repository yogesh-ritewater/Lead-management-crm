import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AppHeader } from "@/components/app-header";
import { PageTitle, tableWrap, tbodyCls, th, theadCls } from "@/components/ui";
import { listDistricts, listStatesWithCounts } from "@/lib/admin/states";
import { requireUser } from "@/lib/dal";
import { AddDistrictsForm, AddStateForm, DistrictRow, StateToggle } from "./forms";

export const metadata: Metadata = { title: "States · Rite Solar Lead CRM" };

type SP = Promise<{ state?: string }>;

export default function StatesPage({ searchParams }: { searchParams: SP }) {
  return (
    <main className="mx-auto w-full max-w-7xl p-6">
      <Suspense fallback={<div className="h-10" />}>
        <AppHeader />
      </Suspense>
      <Suspense fallback={<p className="mt-6 text-sm text-zinc-500">Loading…</p>}>
        <Body searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const card = "rounded-2xl border border-zinc-100 bg-white p-4 shadow-sm dark:border-zinc-800";

async function Body({ searchParams }: { searchParams: SP }) {
  await requireUser("admin");
  const sp = await searchParams;
  const list = await listStatesWithCounts();
  const open = list.find((s) => s.id === Number(sp.state)) ?? list[0];
  const dists = open ? await listDistricts(open.id) : [];

  return (
    <>
      <PageTitle title="States and districts" sub="Every lead belongs to a state. The state picker in the top bar shows one state at a time." />
      <div className="mt-4 grid gap-4 lg:grid-cols-[22rem_1fr]">
        <div className="space-y-4">
          <section className={card}>
            <h2 className="mb-2 font-semibold">States</h2>
            <ul className="divide-y divide-zinc-100 text-sm dark:divide-zinc-800">
              {list.map((s) => (
                <li key={s.id} className={`flex items-center justify-between gap-2 py-2 ${s.id === open?.id ? "font-semibold" : ""}`}>
                  <Link href={`/admin/states?state=${s.id}`} className={`min-w-0 hover:text-blue-700 ${s.isActive ? "" : "text-zinc-400 line-through"}`}>
                    {s.name} <span className="text-xs font-normal text-zinc-500">({s.code})</span>
                    <span className="block text-xs font-normal text-zinc-500">
                      {s.districts} districts · {s.leads.toLocaleString("en-IN")} leads
                    </span>
                  </Link>
                  <StateToggle id={s.id} isActive={s.isActive} />
                </li>
              ))}
            </ul>
          </section>
          <section className={card}>
            <h2 className="mb-2 font-semibold">Add a state</h2>
            <AddStateForm />
          </section>
        </div>

        {open && (
          <section className={`${card} space-y-4`}>
            <h2 className="font-semibold">
              {open.name} · {dists.length} districts
            </h2>
            <AddDistrictsForm key={open.id} stateId={open.id} stateName={open.name} />
            {dists.length > 0 && (
              <div className={tableWrap}>
                <table className="w-full text-sm">
                  <thead className={theadCls}>
                    <tr>
                      <th className={th}>District</th>
                      <th className={th}>Other spellings (matched on import)</th>
                      <th className={`${th} text-right`}>Leads</th>
                      <th className={th} />
                    </tr>
                  </thead>
                  <tbody className={tbodyCls}>
                    {dists.map((d) => (
                      <DistrictRow key={d.id} {...d} />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </div>
    </>
  );
}
