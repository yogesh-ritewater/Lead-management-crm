// Leads: a light page — the leads called in the last 5 days, in the RS Maha Leads (RC Lead Tracker) layout.
// Everything else (tabs, filters, downloads) is on "Full breakdown" (/leads/unassigned).
import { Link, useSearchObject, useServerData } from "@/router";
import { ScrollTable } from "@/components/scroll-table";
import { PageTitle, TabCount, n, tableWrap, tbodyCls, td, th, theadCls } from "@/components/ui";
import { formatDay } from "@/lib/day";
import { loadRecentLeads } from "./data";

const TITLE = "Leads · Rite Solar Lead CRM";
type SP = { day?: string; tc?: string; page?: string };

export default function RecentLeadsPage() {
  const searchParams = useSearchObject<SP>();
  return (
    <main className="mx-auto w-full max-w-7xl px-6 pb-6">
      <title>{TITLE}</title>
      <>
        <Body searchParams={searchParams} />
      </>
    </main>
  );
}

// Columns that hold long text get room; the rest stay on one line.
// Compact cells: tight padding, small text; long text is cut to one line (full text on hover).
// Same look as the other tables (shared th / td).
const cell = td;
const head = th;
const CUT: Record<string, string> = { Name: "max-w-36", Stage: "max-w-32", District: "max-w-28", Source: "max-w-24", Remarks: "max-w-56" };

const BADGE = {
  new: { label: "New added", short: "New", cls: "bg-sky-100 text-sky-800 ring-sky-200" },
  called: { label: "Called", short: "Called", cls: "bg-amber-100 text-amber-800 ring-amber-200" },
  booked: { label: "Appointment booked", short: "Booked", cls: "bg-green-100 text-green-800 ring-green-200" },
} as const;

function Badge({ kind, short, title }: { kind: keyof typeof BADGE; short?: boolean; title?: string }) {
  const b = BADGE[kind];
  return (
    <span title={title ?? b.label} className={`inline-block whitespace-nowrap rounded-full font-medium ring-1 ${short ? "px-1.5 text-[11px]" : "px-2 py-0.5 text-xs"} ${b.cls}`}>
      {short ? b.short : b.label}
    </span>
  );
}

const DOT = { new: "bg-sky-500", called: "bg-amber-500", booked: "bg-green-600" } as const;

function Body({ searchParams }: { searchParams: SP }) {
  const sp = searchParams;
  const d = useServerData(loadRecentLeads, sp);
  const qs = (o: Record<string, string | number | null | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ day: d.day, tc: d.tc, kind: d.kind, ...o })) if (v != null && v !== "") p.set(k, String(v));
    const q = p.toString();
    return `/leads${q ? `?${q}` : ""}`;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <PageTitle title="Leads" sub={`Last 5 days: every lead added, called or booked · ${d.total}, as in the RC Lead Tracker sheet`} />
        <div className="flex flex-wrap gap-2">
          {d.canExport && (
            <a href={`/api/leads/recent/export${qs({}).slice("/leads".length)}`} download className="btn-ghost" title="Every call in this selection, all pages: a lead called twice is there twice">
              ⬇ Download Excel ({n(d.count)})
            </a>
          )}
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

      {/* Filters, in the same tab boxes as Appointments: what happened (with its badge colour as a dot), the day,
          and the telecaller. Counts follow the other filters. */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="tabs">
          <Link href={qs({ kind: null, page: null })} className={`tab ${!d.kind ? "tab-on" : ""}`}>
            Everything <TabCount n={d.allKinds} on={!d.kind} />
          </Link>
          {d.kinds.map((k) => {
            const on = d.kind === k.kind;
            return (
              <Link key={k.kind} href={qs({ kind: k.kind, page: null })} className={`tab inline-flex items-center gap-1.5 ${on ? "tab-on" : ""}`}>
                <span className={`h-2 w-2 rounded-full ${DOT[k.kind]}`} aria-hidden />
                {BADGE[k.kind].label} <TabCount n={k.count} on={on} />
              </Link>
            );
          })}
        </div>
        <form method="get" action="/leads" className="ml-auto">
          {d.day && <input type="hidden" name="day" value={d.day} />}
          {d.kind && <input type="hidden" name="kind" value={d.kind} />}
          <select key={d.tc ?? ""} name="tc" defaultValue={d.tc ?? ""} aria-label="Telecaller" className="field" onChange={(e) => e.currentTarget.form?.requestSubmit()}>
            <option value="">All telecallers</option>
            {d.tcs.map((t) => (
              <option key={t} value={t}>
                {t === "—" ? "No telecaller" : t}
              </option>
            ))}
          </select>
        </form>
      </div>

      {/* Day-wise: a lead counts on every day it was added, called or booked, so a recall leaves earlier days as they were. Every call counts, as on the Dashboard. */}
      <div className="tabs">
        <Link href={qs({ day: null, page: null })} title="Every call: a lead called twice is counted twice." className={`tab ${!d.day ? "tab-on" : ""}`}>
          All 5 days <TabCount n={d.allDays} on={!d.day} />
        </Link>
        {d.days.map((x) => (
          <Link key={x.day} href={qs({ day: x.day, page: null })} className={`tab ${d.day === x.day ? "tab-on" : ""}`}>
            {formatDay(x.day)} <TabCount n={x.count} on={d.day === x.day} />
          </Link>
        ))}
      </div>

      <ScrollTable className={tableWrap}>
        <table className="w-full text-sm">
          <thead className={theadCls}>
            <tr>
              <th className={head}>Activity</th>
              {d.head.map((h) => (
                <th key={h} className={head}>
                  {h.trim()}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className={tbodyCls}>
            {d.rows.length === 0 && (
              <tr>
                <td colSpan={d.head.length + 1} className="px-3 py-8 text-center text-zinc-500">
                  No leads called in this selection.
                </td>
              </tr>
            )}
            {d.rows.map((r) => (
              <tr key={`${r.id}-${r.day}-${r.call?.nth ?? 0}`} className="hover:bg-blue-50/40">
                <td className={cell}>
                  {/* One badge: the furthest it got (Booked › Called › New); hover lists everything. */}
                  {(() => {
                    const top = (["booked", "called", "new"] as const).find((k) => r.tags.includes(k));
                    const call = r.call?.outcome ? `${r.repeat || "Called"} at ${r.call.time}: ${r.call.outcome}` : "";
                    return (
                      <span className="inline-flex items-center gap-1">
                        {top && !(r.repeat && top === "called") && <Badge kind={top} short title={[r.tags.map((t) => BADGE[t].label).join(" + "), call].filter(Boolean).join(" · ")} />}
                        {r.repeat && (
                          <span title={call} className="inline-block whitespace-nowrap rounded-full bg-orange-600 px-1.5 text-[11px] font-medium text-white">
                            {r.call!.of === 2 ? "Called twice" : `Called ${r.call!.of} times`} · {["1st", "2nd", "3rd"][r.call!.nth - 1] ?? `${r.call!.nth}th`}
                          </span>
                        )}
                      </span>
                    );
                  })()}
                </td>
                {r.cells.map((c, i) => {
                  const h = d.head[i];
                  if (i === 0)
                    return (
                      <td key={i} className={cell}>
                        <Link href={`/leads/${r.id}`} className="text-blue-700 hover:underline">
                          {c || r.id}
                        </Link>
                      </td>
                    );
                  return (
                    <td key={i} className={`${cell} ${CUT[h] ? `${CUT[h]} truncate` : ""}`} title={CUT[h] && c ? c : undefined}>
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
            Page {d.page} of {d.pages} · {d.shownText}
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
