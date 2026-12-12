import { Link, useSearchObject, useServerData } from "@/router";
import { Suspense } from "react";
import { BulkDeleteBar, RowCheck } from "@/components/bulk-delete";
import { ScrollTable } from "@/components/scroll-table";
import { PageTitle, n, tableWrap, tbodyCls, td, th, theadCls } from "@/components/ui";
import { formatDay, istDate } from "@/lib/day";
import { MarkDuplicate, ScheduleForm } from "./forms";
import { PageSkeleton } from "@/components/page-skeleton";
import { loadReviewPage } from "./page.data";

const TITLE = "Sheet leads to sort out · Rite Solar Lead CRM";

const PAGE = 100;
type SP = { group?: string; page?: string; q?: string; by?: string; from?: string; to?: string };

export default function ReviewPage() {
  const searchParams = useSearchObject<SP>();
  return (
    <main className="mx-auto w-full max-w-7xl px-6 pb-6">
      <title>{TITLE}</title>
      <PageTitle title="Sheet leads to sort out" sub="Copied from the Google Sheet as written. Each needs a decision before the team can work on it." />
      <Suspense fallback={<PageSkeleton />}>
        <Body searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

function Body({ searchParams }: { searchParams: SP }) {
  const sp = searchParams;
  const { by, from, to, dates, counts, group, help, page, q, total, rows, owners, today } = useServerData(loadReviewPage, {
    sp: { group: sp.group, page: sp.page, q: sp.q, by: sp.by, from: sp.from, to: sp.to },
    perPage: PAGE,
  });
  const dateParams: Record<string, string> = dates ? { by, ...(from ? { from } : {}), ...(to ? { to } : {}) } : {};
  const pages = Math.max(1, Math.ceil(total / PAGE));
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
      <p className="text-sm text-zinc-500">{help}</p>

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
