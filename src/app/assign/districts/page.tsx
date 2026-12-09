import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AppHeader } from "@/components/app-header";
import { Alert, n, PageTitle, tableWrap, th, theadCls } from "@/components/ui";
import { districtCover } from "@/lib/assign/service";
import { requireUser } from "@/lib/dal";
import { saveCover } from "./actions";

export const metadata: Metadata = { title: "Telecaller districts · Rite Solar Lead CRM" };

type SP = Promise<{ saved?: string }>;

export default function DistrictsPage({ searchParams }: { searchParams: SP }) {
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

const cell = "border-zinc-200 px-3 py-2";

async function Body({ searchParams }: { searchParams: SP }) {
  await requireUser("manager", "admin");
  const sp = await searchParams;
  const { districts, links, telecallers } = await districtCover();
  const on = new Set(links.map((l) => `${l.userId}_${l.districtId}`));
  const count = (uid: number) => links.filter((l) => l.userId === uid).length;

  return (
    <>
      <PageTitle
        title="Telecaller districts"
        sub="Tick the districts each telecaller covers. Assign today gives her new leads from these districts first; leads with no district, or from a district nobody working today covers, are shared equally."
      />
      {sp.saved && (
        <div className="mt-4">
          <Alert tone="green">Saved. Assign today now uses these districts.</Alert>
        </div>
      )}
      <form action={saveCover} className="mt-5 space-y-4">
        <div className={tableWrap}>
          <table className="w-full text-sm">
            <thead className={`${theadCls} border-b border-zinc-200`}>
              <tr className="divide-x divide-zinc-200">
                <th className={th}>District</th>
                <th className={`${th} text-right`}>Unassigned</th>
                <th className={`${th} text-right`}>All leads</th>
                {telecallers.map((t) => (
                  <th key={t.id} className={`${th} text-center`}>
                    {t.name} <span className="font-normal normal-case text-zinc-500">({count(t.id)})</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200">
              {districts.map((d) => (
                <tr key={d.id} className="divide-x divide-zinc-200 hover:bg-blue-50/40">
                  <td className={`${cell} font-medium`}>{d.name}</td>
                  <td className={`${cell} text-right tabular-nums`}>{d.unassigned ? n(d.unassigned) : <span className="text-zinc-300">—</span>}</td>
                  <td className={`${cell} text-right tabular-nums text-zinc-500`}>{n(d.total)}</td>
                  {telecallers.map((t) => (
                    <td key={t.id} className={`${cell} text-center`}>
                      <input
                        type="checkbox"
                        name={`c_${t.id}_${d.id}`}
                        defaultChecked={on.has(`${t.id}_${d.id}`)}
                        aria-label={`${t.name} covers ${d.name}`}
                        className="h-4 w-4 accent-blue-600"
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-end gap-3">
          <Link href="/assign" className="btn-ghost">
            Back to Assign today
          </Link>
          <button className="btn">Save districts</button>
        </div>
      </form>
    </>
  );
}
