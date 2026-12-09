import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AppHeader } from "@/components/app-header";
import { BulkDeleteBar, RowCheck } from "@/components/bulk-delete";
import { ScrollTable } from "@/components/scroll-table";
import { PageTitle, n, tableWrap, tbodyCls, td, th, theadCls } from "@/components/ui";
import { requireUser } from "@/lib/dal";
import { formatDay, istDate } from "@/lib/day";
import { isDay } from "@/lib/assign/rules";
import type { DateFilter } from "@/lib/queue/service";
import { GROUPS, groupCounts, groupList, groupTotal, isGroup, noDateByOwner } from "@/lib/review/service";
import { MarkDuplicate, ScheduleForm } from "./forms";

export const metadata: Metadata = { title: "Sheet leads to sort out · Rite Solar Lead CRM" };

const PAGE = 100;
type SP = Promise<{ group?: string; page?: string; q?: string; by?: string; from?: string; to?: string }>;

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
  // Date filter: lead date (import day when the sheet gave none) or last called. A reversed range is swapped.
  const by: DateFilter["by"] = sp.by === "called" ? "called" : "lead";
  let from = isDay(sp.from) ? sp.from : null;
  let to = isDay(sp.to) ? sp.to : null;
  if (from && to && from > to) [from, to] = [to, from];
  const dates: DateFilter | undefined = from || to ? { by, from, to } : undefined;
  const dateParams: Record<string, string> = dates ? { by, ...(from ? { from } : {}), ...(to ? { to } : {}) } : {};

  const counts = await groupCounts(dates);
  const group = isGroup(sp.group) ? sp.group : (counts.find((c) => c.key !== "all" && c.n > 0)?.key ?? "all");
  const page = Math.max(1, Number(sp.page) || 1);
  const q = group === "all" ? (sp.q ?? "").trim().slice(0, 100) : "";
  const total = q ? await groupTotal(group, q, dates) : counts.find((c) => c.key === group)!.n;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const [rows, owners] = await Promise.all([groupList(group, page, PAGE, q, dates), group === "nodate" ? noDateByOwner() : Promise.resolve(null)]);
  const today = istDate();
  const pageHref = (p: number) => `?${new URLSearchParams({ group, ...(q ? { q } : {}), ...dateParams, page: String(p) })}`;
  const field = "rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm shadow-sm";

  return (
    <div className="mt-4 space-y-4">
      <div className="tabs">
        {counts.map((c) => (
          <Link
            key={c.key}
            href={`?${new URLSearchParams({ group: c.key, ...dateParams })}`}
            className={`tab ${group === c.key ? "tab-on" : ""}`}
          >
            {c.label} ({n(c.n)})
          </Link>
        ))}
      </div>
      <p className="text-sm text-zinc-500">{GROUPS[group].help}</p>

      <form method="get" className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="group" value={group} />
        {group === "all" && (
          <input
            type="search"
            name="q"
            defaultValue={q}
            placeholder="Search name, mobile, district, telecaller, stage, Lead ID or sheet row"
            aria-label="Search leads"
            className={`w-full max-w-md ${field}`}
          />
        )}
        <select name="by" defaultValue={by} aria-label="Which date" className={field}>
          <option value="lead">Lead date</option>
          <option value="called">Last called</option>
        </select>
        <label className="flex items-center gap-1 text-sm text-zinc-600">
          From
          <input type="date" name="from" defaultValue={from ?? ""} max={today} className={field} />
        </label>
        <label className="flex items-center gap-1 text-sm text-zinc-600">
          To
          <input type="date" name="to" defaultValue={to ?? ""} max={today} className={field} />
        </label>
        <button className="btn">{group === "all" ? "Search" : "Show"}</button>
        <Link
          href={`?group=${group}`}
          className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-medium text-zinc-600 shadow-sm transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
        >
          <span aria-hidden>✕</span> Clear filter
        </Link>
        {(q || dates) && (
          <>
            <span className="text-sm text-zinc-500">
              {n(total)} {total === 1 ? "lead" : "leads"}
              {q && <> match &quot;{q}&quot;</>}
              {dates && (
                <>
                  {" "}
                  · {by === "called" ? "last called" : "lead date"} {from ? formatDay(from) : "…"} – {to ? formatDay(to) : "today"}
                </>
              )}
            </span>
          </>
        )}
      </form>

      {owners && owners.length > 0 && <ScheduleForm owners={owners} today={today} />}

      <BulkDeleteBar />
      <ScrollTable className={tableWrap}>
        <table className="w-full text-sm">
          <thead className={theadCls}>
            <tr>
              {["", "Lead ID", "Sheet row", "Lead date", "Name", "Mobile", "Sheet stage", "Status", "Telecaller", "Called", group === "repeat" ? "First row with this number" : group === "nodistrict" ? "District as written" : group === "all" ? "District" : ""].map((h, i) => (
                <th key={i} className={th}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className={tbodyCls}>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={`${td} w-8`}>
                  <RowCheck id={r.id} />
                </td>
                <td className={`${td} tabular-nums`}>
                  <Link href={`/leads/${r.id}`} className="text-blue-700 hover:underline dark:text-blue-400">
                    {r.id}
                  </Link>
                </td>
                <td className={`${td} tabular-nums text-zinc-500`}>{r.row == null ? "—" : r.row >= 1_000_000 ? <span title="From another tab of the tracker (Lost leads, Before Sept 2026 …)">other tab</span> : r.row}</td>
                <td className={`${td} whitespace-nowrap`}>{r.leadDate ? formatDay(r.leadDate) : ""}</td>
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
                  {group === "all" && r.district}
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={11} className="px-3 py-6 text-center text-zinc-500">
                  {q || dates ? "No leads match this search." : "Nothing left here."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </ScrollTable>

      {pages > 1 && (
        <div className="flex items-center justify-end gap-3 text-sm">
          {page > 1 && (
            <Link href={pageHref(page - 1)} className="underline">
              ← Previous
            </Link>
          )}
          <span className="text-zinc-500">
            Page {page} of {pages}
          </span>
          {page < pages && (
            <Link href={pageHref(page + 1)} className="underline">
              Next →
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
