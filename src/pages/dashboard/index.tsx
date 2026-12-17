import { Link, useSearchObject, useServerData } from "@/router";
import { Suspense } from "react";
import { PageTitle, n, pct, tableWrap, tbodyCls, td, th, theadCls } from "@/components/ui";
import { PageSkeleton } from "@/components/page-skeleton";
import { formatDay } from "@/lib/day";
import { loadDashboardPage } from "./data";

const TITLE = "Dashboard · Rite Solar Lead CRM";

type SP = { from?: string; to?: string; by?: string };

export default function DashboardPage() {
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

const isDay = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
// With no dates picked the range covers everything: from this day up to today.
const EARLIEST = "2000-01-01";
const card = "rounded-2xl border border-zinc-100 bg-white shadow-sm p-3 dark:border-zinc-800";
const BY = [
  { key: "source", label: "Lead source" },
  { key: "district", label: "District" },
  { key: "batch", label: "Batch" },
] as const;

function Body({ searchParams }: { searchParams: SP }) {
  const sp = searchParams;
  const { today, t, age, fun, tcs, hist, back, split, sheet, booked } = useServerData(loadDashboardPage, {
    from: sp.from,
    to: sp.to,
    by: sp.by,
  });
  const hasRange = isDay(sp.from) || isDay(sp.to);
  const to = isDay(sp.to) ? sp.to! : today;
  const from = isDay(sp.from) ? sp.from! : EARLIEST;
  const by = BY.find((b) => b.key === sp.by)?.key ?? "source";
  const qs = (extra: Record<string, string>) =>
    `/dashboard?${new URLSearchParams({ ...(isDay(sp.from) ? { from } : {}), ...(isDay(sp.to) ? { to } : {}), by, ...extra })}`;

  return (
    <div className="space-y-6">
      <PageTitle title="Dashboard" sub={formatDay(today, true)} />

      {/* Sheet leads that need a decision: one line, one number. The breakdown is on the list itself. */}
      {sheet > 0 && (
        <Link
          href="/review"
          className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/60 px-4 py-2.5 text-sm hover:border-amber-400 dark:border-amber-900 dark:bg-amber-950/20"
        >
          <span className="text-amber-900 dark:text-amber-300">
            <b className="tabular-nums">{n(sheet)}</b> sheet leads need a decision
          </span>
          <span className="ml-auto text-xs text-blue-700 dark:text-blue-400">Sort them out →</span>
        </Link>
      )}

      {/* Appointments the telecallers booked today: the list, with the SolarOps download. */}
      <Link
        href="/appointments/booked"
        className="flex items-center gap-3 rounded-xl border border-green-200 bg-green-50/60 px-4 py-3 text-sm hover:border-green-400"
      >
        <span className="text-lg" aria-hidden>📅</span>
        <span className="text-green-900">
          <b className="tabular-nums">{n(booked)}</b> appointments booked today by the telecallers
        </span>
        <span className="ml-auto text-xs font-medium text-blue-700">Open the list →</span>
      </Link>

      {/* Today */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Tile label="New leads today" value={t.newLeads} />
        <Tile label="Callbacks due today" value={t.dueToday} />
        <Tile
          label="Overdue callbacks"
          value={t.overdue}
          red={t.overdue > 0}
          sub={t.overdue > 0 ? `1–2d ${n(age.d1to2)} · 3–7d ${n(age.d3to7)} · 8+d ${n(age.d8plus)}` : "none overdue"}
        />
        <Tile label="Calls made today" value={t.callsMade} />
        <Tile label="Appointments today" value={t.appointments} />
        <Tile
          label="Backlog"
          value={back.waiting}
          sub={back.days != null ? `≈ ${n(back.days)} working days to clear` : "never called, unassigned"}
          title={`Unassigned leads never called${back.days != null ? ` · ${n(back.perDay)} first calls a day lately` : ""}`}
        />
      </div>

      {/* Range */}
      <form className="flex flex-wrap items-end gap-3 text-sm" action="/dashboard">
        <input type="hidden" name="by" value={by} />
        <label>
          From
          <input name="from" type="date" defaultValue={isDay(sp.from) ? from : ""} max={today} className="ml-2 rounded-md border border-zinc-300 px-2 py-1 dark:border-zinc-700 dark:bg-zinc-900" />
        </label>
        <label>
          To
          <input name="to" type="date" defaultValue={isDay(sp.to) ? to : ""} max={today} className="ml-2 rounded-md border border-zinc-300 px-2 py-1 dark:border-zinc-700 dark:bg-zinc-900" />
        </label>
        <button className="btn-ghost btn-sm">Show</button>
        <Link
          href={`/dashboard?${new URLSearchParams({ by })}`}
          className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 bg-white px-2.5 py-1 text-xs font-medium text-zinc-600 shadow-sm transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
        >
          <span aria-hidden>✕</span> Clear filter
        </Link>
      </form>

      <div className={card}>
        <h2 className="mb-3 font-semibold">Funnel ({hasRange ? "leads dated in this range" : "all leads"})</h2>
        <div className="space-y-2">
          {fun.map((f) => (
            <div key={f.label} className="grid grid-cols-[180px_1fr_140px] items-center gap-3 text-sm">
              <span>{f.label}</span>
              <div className="h-5 rounded bg-zinc-100 dark:bg-zinc-800">
                <div className="h-5 rounded bg-blue-600" style={{ width: fun[0].value ? `${Math.max(0.5, (f.value / fun[0].value) * 100)}%` : 0 }} />
              </div>
              <span className="text-right tabular-nums">
                {n(f.value)} <span className="text-zinc-500">({pct(f.value, fun[0].value)})</span>
              </span>
            </div>
          ))}
        </div>
      </div>

      <section>
        <h2 className="mb-2 font-semibold">Telecallers{hasRange ? ` (${isDay(sp.from) ? formatDay(from) : "start"} – ${formatDay(to)})` : ""}</h2>
        <Table
          head={["Telecaller", "Open leads now", "Calls made", "Connected", "Appointments", "Conversion", "Overdue now"]}
          rows={tcs.map((r) => [
            r.name,
            n(r.assigned),
            n(r.calls),
            n(r.connected),
            n(r.appointments),
            pct(r.appointments, r.connected),
            <span key="o" className={r.overdue ? "text-red-600" : ""}>{n(r.overdue)}</span>,
          ])}
        />
      </section>

      <section>
        <div className="mb-2 flex items-baseline justify-between gap-3">
          <h2 className="font-semibold">
            Calls against target <span className="text-xs font-normal text-zinc-500">(target = leads given for that day)</span>
          </h2>
          <Link href="/dashboard/notes" className="text-sm font-medium text-blue-600 hover:underline">
            Daily notes →
          </Link>
        </div>
        <div className={tableWrap}>
          <table className="w-full text-sm">
            <thead className={theadCls}>
              <tr>
                <th className={th}>Telecaller</th>
                {hist.days.map((d) => (
                  <th key={d} className={th}>
                    {d === today ? "Today" : formatDay(d).slice(0, 6)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className={tbodyCls}>
              {hist.rows.map((r) => (
                <tr key={r.name}>
                  <td className={td}>{r.name}</td>
                  {r.cells.map((c) => (
                    <td key={c.day} className={`${td} align-top`}>
                      {c.onLeave ? (
                        <span className="text-zinc-500">Leave</span>
                      ) : (
                        <>
                          <span className="tabular-nums" title={c.target ? `${c.calls} calls · ${c.target} leads given for this day` : "No leads given for this day"}>
                            {c.calls} / {c.target || "—"}
                          </span>
                          {c.target > 0 && c.calls < c.target && c.day !== today && (
                            <span className="ml-1 text-xs text-red-600 tabular-nums">−{c.target - c.calls}</span>
                          )}
                          {c.reason && (
                            <Link
                              href={`/dashboard/notes?day=${c.day}`}
                              title={c.reason}
                              className="block max-w-48 truncate text-xs text-zinc-500 hover:underline"
                            >
                              “{c.reason}”
                            </Link>
                          )}
                        </>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2 className="mb-2 font-semibold">Breakdown (leads dated in this range)</h2>
        <div className="mb-3 tabs">
          {BY.map((b) => (
            <Link
              key={b.key}
              href={qs({ by: b.key })}
              className={`tab ${by === b.key ? "tab-on" : ""}`}
            >
              {b.label}
            </Link>
          ))}
        </div>
        <Table
          head={[BY.find((b) => b.key === by)!.label, "Leads", "Contacted", "Appointments", "Conversion"]}
          rows={split.map((r) => [r.key, n(r.leads), n(r.contacted), n(r.booked), pct(r.booked, r.leads)])}
        />
      </section>

      <div className="flex justify-end">
        <Link href="/assign/assigned" className="btn-ghost">
          See who got which leads →
        </Link>
      </div>
    </div>
  );
}

function Tile({ label, value, red, sub, title }: { label: string; value: number; red?: boolean; sub?: string; title?: string }) {
  return (
    <div className={card} title={title}>
      <div className="text-xs uppercase tracking-wide text-zinc-500">{label}</div>
      <div className={`mt-0.5 text-xl font-semibold tabular-nums ${red ? "text-red-600" : ""}`}>{n(value)}</div>
      {sub && <div className="mt-0.5 text-xs text-zinc-400">{sub}</div>}
    </div>
  );
}

function Table({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  if (!rows.length) return <p className="text-sm text-zinc-500">Nothing in this range.</p>;
  return (
    <div className={tableWrap}>
      <table className="w-full text-sm">
        <thead className={theadCls}>
          <tr>
            {head.map((h) => (
              <th key={h} className={th}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className={tbodyCls}>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className={`${td} ${j ? "tabular-nums" : ""}`}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
