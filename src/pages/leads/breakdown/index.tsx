// Leads → Full breakdown: every lead called in the last 5 days, in the RS Maha Leads (RC Lead Tracker) layout.
import { Link, useSearchObject, useServerData } from "@/router";
import { Suspense } from "react";
import { ScrollTable } from "@/components/scroll-table";
import { PageTitle, n, tableWrap, tbodyCls, td, th, theadCls } from "@/components/ui";
import { PageSkeleton } from "@/components/page-skeleton";
import { formatDay } from "@/lib/day";
import { LeadsSwitch } from "../leads-switch";
import { loadBreakdownPage } from "./data";

const TITLE = "Full breakdown · Rite Solar Lead CRM";
type SP = { day?: string; tc?: string; page?: string };

export default function BreakdownPage() {
  const searchParams = useSearchObject<SP>();
  return (
    <main className="mx-auto w-full max-w-7xl px-6 pb-6">
      <title>{TITLE}</title>
      <PageTitle title="Leads" />
      <LeadsSwitch on="breakdown" />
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
  const d = useServerData(loadBreakdownPage, sp);
  const qs = (o: Record<string, string | number | null | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ day: d.day, tc: d.tc, ...o })) if (v != null && v !== "") p.set(k, String(v));
    return `/leads/breakdown${p.size ? `?${p}` : ""}`;
  };

  return (
    <div className="mt-4 space-y-4">
      <p className="text-sm text-zinc-600">
        Leads called from {formatDay(d.from)} to {formatDay(d.to)} (in the app, or on the sheet before 15 Dec), as the RC Lead Tracker
        sheet shows them. A lead called on several days is listed once, on its latest call. <b>{n(d.total)}</b> leads.
      </p>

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
        <form method="get" action="/leads/breakdown" className="ml-auto flex items-center gap-2">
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
