import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AppHeader } from "@/components/app-header";
import { PageTitle, n, tableWrap, tbodyCls, td, th, theadCls } from "@/components/ui";
import { requireUser } from "@/lib/dal";
import { formatDay, istDate } from "@/lib/day";
import { GROUPS, groupCounts, groupList, isGroup, noDateByOwner } from "@/lib/review/service";
import { MarkDuplicate, ScheduleForm } from "./forms";

export const metadata: Metadata = { title: "Sheet leads to sort out · Rite Solar Lead CRM" };

const PAGE = 100;
type SP = Promise<{ group?: string; page?: string }>;

export default function ReviewPage({ searchParams }: { searchParams: SP }) {
  return (
    <main className="mx-auto w-full max-w-7xl p-6">
      <Suspense fallback={<div className="h-10" />}>
        <AppHeader />
      </Suspense>
      <PageTitle title="Sheet leads to sort out" sub="Copied from the Google Sheet as written. Each needs a decision before the team can work on it." />
      <Suspense fallback={<p className="mt-6 text-sm text-zinc-500">Loading…</p>}>
        <Body searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Body({ searchParams }: { searchParams: SP }) {
  await requireUser("manager", "admin");
  const sp = await searchParams;
  const counts = await groupCounts();
  const group = isGroup(sp.group) ? sp.group : (counts.find((c) => c.n > 0)?.key ?? "nodate");
  const page = Math.max(1, Number(sp.page) || 1);
  const total = counts.find((c) => c.key === group)!.n;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const [rows, owners] = await Promise.all([groupList(group, page, PAGE), group === "nodate" ? noDateByOwner() : Promise.resolve(null)]);
  const today = istDate();

  return (
    <div className="mt-4 space-y-4">
      <div className="flex flex-wrap gap-1 rounded-lg bg-zinc-100 p-1 text-sm dark:bg-zinc-900">
        {counts.map((c) => (
          <Link
            key={c.key}
            href={`?group=${c.key}`}
            className={`rounded-md px-3 py-1.5 ${group === c.key ? "bg-white font-medium shadow-sm dark:bg-zinc-700" : "text-zinc-600 dark:text-zinc-400"}`}
          >
            {c.label} ({n(c.n)})
          </Link>
        ))}
      </div>
      <p className="text-sm text-zinc-500">{GROUPS[group].help}</p>

      {owners && owners.length > 0 && <ScheduleForm owners={owners} today={today} />}

      <div className={tableWrap}>
        <table className="w-full text-sm">
          <thead className={theadCls}>
            <tr>
              {["Lead ID", "Sheet row", "Name", "Mobile", "Sheet stage", "Status", "Telecaller", "Called", group === "repeat" ? "First row with this number" : group === "nodistrict" ? "District as written" : ""].map((h, i) => (
                <th key={i} className={th}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className={tbodyCls}>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={`${td} tabular-nums`}>
                  <Link href={`/leads/${r.id}`} className="text-blue-700 hover:underline dark:text-blue-400">
                    {r.id}
                  </Link>
                </td>
                <td className={`${td} tabular-nums text-zinc-500`}>{r.row ?? "—"}</td>
                <td className={td}>{r.name ?? ""}</td>
                <td className={`${td} tabular-nums`}>
                  {r.mobile ?? <span className="text-amber-700 dark:text-amber-400">{r.mobileRaw ?? "(blank)"}</span>}
                </td>
                <td className={td}>{r.stage ?? ""}</td>
                <td className={td}>{r.status}</td>
                <td className={td}>{r.owner ?? ""}</td>
                <td className={td}>{r.lastCalledAt ? formatDay(istDate(r.lastCalledAt)) : ""}</td>
                <td className={td}>
                  {group === "repeat" && r.firstId && (
                    <span className="flex items-center gap-3">
                      <Link href={`/leads/${r.firstId}`} className="text-blue-700 hover:underline dark:text-blue-400">
                        Lead {r.firstId}
                      </Link>
                      <span className="text-zinc-500">
                        row {r.firstRow} · {r.firstStatus}
                      </span>
                      <MarkDuplicate leadId={r.id} />
                    </span>
                  )}
                  {group === "nodistrict" && r.districtRaw}
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={9} className="px-3 py-6 text-center text-zinc-500">
                  Nothing left here.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {pages > 1 && (
        <div className="flex items-center justify-end gap-3 text-sm">
          {page > 1 && (
            <Link href={`?group=${group}&page=${page - 1}`} className="underline">
              ← Previous
            </Link>
          )}
          <span className="text-zinc-500">
            Page {page} of {pages}
          </span>
          {page < pages && (
            <Link href={`?group=${group}&page=${page + 1}`} className="underline">
              Next →
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
