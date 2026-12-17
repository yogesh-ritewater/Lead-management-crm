// Leads: a light page — the leads called in the last 5 days, in the RS Maha Leads (RC Lead Tracker) layout.
// Everything else (tabs, filters, downloads) is on "Full breakdown" (/leads/unassigned).
import { Link, useSearchObject, useServerData } from "@/router";
import { Suspense } from "react";
import { ScrollTable } from "@/components/scroll-table";
import { PageTitle, n, tableWrap, tbodyCls, td, th, theadCls } from "@/components/ui";
import { PageSkeleton } from "@/components/page-skeleton";
import { formatDay } from "@/lib/day";
import { loadRecentLeads } from "./data";

const TITLE = "Leads · Rite Solar Lead CRM";
type SP = { day?: string; tc?: string; page?: string };

export default function RecentLeadsPage() {
  const searchParams = useSearchObject<SP>();
  return (
    <main className="mx-auto w-full max-w-7xl px-6 pb-6">
      <title>{TITLE}</title>
      <Suspense fallback={<PageSkeleton />}>
        <Body searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

// Columns that hold long text get room; the rest stay on one line.
const WIDE: Record<string, string> = { "Consumer Name": "min-w-44", Address: "min-w-56", "Telecaller Remarks": "min-w-72", "Pipeline Stage": "min-w-40" };

function Body({ searchParams }: { searchParams: SP }) {
  const sp = searchParams;
  const d = useServerData(loadRecentLeads, sp);
  const qs = (o: Record<string, string | number | null | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ day: d.day, tc: d.tc, ...o })) if (v != null && v !== "") p.set(k, String(v));
    return `/leads${p.size ? `?${p}` : ""}`;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <PageTitle title="Leads" sub={`Called in the last 5 days · ${n(d.total)} leads, as in the RC Lead Tracker sheet`} />
        <div className="flex gap-2">
          {d.canAdd && (
            <Link href="/leads/add" className="btn-ghost">
              + Add lead
            </Link>
          )}
          <Link href="/leads/unassigned" className="btn">
            Full breakdown →
          </Link>
        </div>
      </div>

      {/* Day-wise: click a day to see only its calls. */}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Link href={qs({ day: null, page: null })} className={`tab ${!d.day ? "tab-on" : ""}`}>
          All 5 days ({n(d.total)})
        </Link>
        {d.days.map((x) => (
          <Link key={x.day} href={qs({ day: x.day, page: null })} className={`tab ${d.day === x.day ? "tab-on" : ""}`}>
            {formatDay(x.day)} ({n(x.count)})
          </Link>
        ))}
        <form method="get" action="/leads" className="ml-auto flex items-center gap-2">
          {d.day && <input type="hidden" name="day" value={d.day} />}
          <select name="tc" defaultValue={d.tc ?? ""} className="field" onChange={(e) => e.currentTarget.form?.requestSubmit()}>
            <option value="">All telecallers</option>
            {d.tcs.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </form>
      </div>

      <ScrollTable className={tableWrap}>
        <table className="w-full text-sm">
          <thead className={theadCls}>
            <tr>
              {d.head.map((h) => (
                <th key={h} className={th}>
                  {h.trim()}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className={tbodyCls}>
            {d.rows.length === 0 && (
              <tr>
                <td colSpan={d.head.length} className="px-3 py-8 text-center text-zinc-500">
                  No leads called in this selection.
                </td>
              </tr>
            )}
            {d.rows.map((r) => (
              <tr key={r.id} className="hover:bg-blue-50/40">
                {r.cells.map((c, i) => {
                  const h = d.head[i];
                  if (i === 0)
                    return (
                      <td key={i} className={td}>
                        <Link href={`/leads/${r.id}`} className="text-blue-700 hover:underline">
                          {c || r.id}
                        </Link>
                      </td>
                    );
                  return (
                    <td key={i} className={`${td} ${WIDE[h] ? `${WIDE[h]} whitespace-normal` : ""} ${typeof c === "number" ? "text-right tabular-nums" : ""}`}>
                      {c}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollTable>

      {d.pages > 1 && (
        <div className="flex items-center justify-between text-sm text-zinc-600">
          <span>
            Page {d.page} of {d.pages} · {n(d.count)} leads
          </span>
          <span className="flex gap-2">
            {d.page > 1 && (
              <Link href={qs({ page: d.page - 1 })} className="btn-ghost btn-sm">
                ← Previous
              </Link>
            )}
            {d.page < d.pages && (
              <Link href={qs({ page: d.page + 1 })} className="btn-ghost btn-sm">
                Next →
              </Link>
            )}
          </span>
        </div>
      )}
    </div>
  );
}
