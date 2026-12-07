import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AppHeader } from "@/components/app-header";
import { PageTitle, n, pct, tableWrap, tbodyCls, td, th, theadCls } from "@/components/ui";
import { requireUser } from "@/lib/dal";
import {
  ageing,
  backlog,
  breakdown,
  funnel,
  targetHistory,
  telecallerTable,
  todayFigures,
} from "@/lib/dashboard/service";
import { formatDay, istDate } from "@/lib/day";
import { groupCounts } from "@/lib/review/service";

export const metadata: Metadata = { title: "Dashboard · Rite Solar Lead CRM" };

type SP = Promise<{ from?: string; to?: string; by?: string }>;

export default function DashboardPage({ searchParams }: { searchParams: SP }) {
  return (
    <main className="mx-auto w-full max-w-7xl p-6">
      <Suspense fallback={<div className="h-10" />}>
        <AppHeader />
      </Suspense>
      <Suspense fallback={<p className="mt-6 text-sm text-zinc-500">Loading dashboard…</p>}>
        <Body searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const isDay = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
const minusDays = (day: string, k: number) => new Date(Date.parse(`${day}T00:00:00Z`) - k * 86400000).toISOString().slice(0, 10);
const card = "rounded-lg border border-zinc-200 p-4 dark:border-zinc-800";
const BY = [
  { key: "source", label: "Lead source" },
  { key: "district", label: "District" },
  { key: "batch", label: "Batch" },
] as const;

async function Body({ searchParams }: { searchParams: SP }) {
  await requireUser("manager", "admin");
  const sp = await searchParams;
  const today = istDate();
  const to = isDay(sp.to) ? sp.to! : today;
  const from = isDay(sp.from) ? sp.from! : minusDays(to, 29);
  const by = BY.find((b) => b.key === sp.by)?.key ?? "source";
  const qs = (extra: Record<string, string>) => `/dashboard?${new URLSearchParams({ from, to, by, ...extra })}`;

  const [t, age, fun, tcs, hist, back, split, sheet] = await Promise.all([
    todayFigures(today),
    ageing(today),
    funnel(from, to),
    telecallerTable(from, to, today),
    targetHistory(today),
    backlog(today),
    breakdown(by, from, to),
    groupCounts(),
  ]);

  return (
    <div className="space-y-6">
      <PageTitle title="Dashboard" sub={formatDay(today, true)} />

      {sheet.some((g) => g.n > 0) && (
        <section className="rounded-lg border border-amber-300 bg-amber-50/50 p-4 dark:border-amber-800 dark:bg-amber-950/20">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold">Sheet leads to sort out</h2>
            <Link href="/review" className="text-sm text-blue-700 underline dark:text-blue-400">
              Open the list
            </Link>
          </div>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Copied from the Google Sheet as written. Where the sheet left something out, the app left it blank, so these need a decision.
          </p>
          <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-5">
            {sheet.map((g) => (
              <Link key={g.key} href={`/review?group=${g.key}`} className="rounded-lg border border-zinc-200 bg-white p-3 hover:border-amber-400 dark:border-zinc-800 dark:bg-zinc-950">
                <div className="text-2xl font-semibold tabular-nums">{n(g.n)}</div>
                <div className="text-xs text-zinc-500">{g.label}</div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Today */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Tile label="New leads today" value={t.newLeads} />
        <Tile label="Callbacks due today" value={t.dueToday} />
        <Tile label="Overdue callbacks" value={t.overdue} red={t.overdue > 0} />
        <Tile label="Calls made today" value={t.callsMade} />
        <Tile label="Appointments booked today" value={t.appointments} />
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className={card}>
          <h2 className="mb-3 font-semibold">Overdue callbacks by age</h2>
          <div className="grid grid-cols-3 gap-3 text-center">
            <Age label="1–2 days" value={age.d1to2} />
            <Age label="3–7 days" value={age.d3to7} />
            <Age label="8+ days" value={age.d8plus} red />
          </div>
        </div>
        <div className={card}>
          <h2 className="mb-3 font-semibold">Backlog</h2>
          <p className="text-3xl font-semibold tabular-nums">{n(back.waiting)}</p>
          <p className="mt-1 text-sm text-zinc-500">
            unassigned leads never called
            {back.days != null
              ? ` · about ${n(back.days)} working days at the current pace (${n(back.perDay)} first calls a day)`
              : " · no first calls in the last 5 working days to estimate the pace"}
          </p>
        </div>
      </div>

      {/* Range */}
      <form className="flex flex-wrap items-end gap-3 text-sm" action="/dashboard">
        <input type="hidden" name="by" value={by} />
        <label>
          From
          <input name="from" type="date" defaultValue={from} max={today} className="ml-2 rounded-md border border-zinc-300 px-2 py-1 dark:border-zinc-700 dark:bg-zinc-900" />
        </label>
        <label>
          To
          <input name="to" type="date" defaultValue={to} max={today} className="ml-2 rounded-md border border-zinc-300 px-2 py-1 dark:border-zinc-700 dark:bg-zinc-900" />
        </label>
        <button className="rounded-md border border-zinc-300 px-3 py-1 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">Show</button>
        <span className="text-zinc-500">
          {formatDay(from)} – {formatDay(to)}
        </span>
      </form>

      <div className={card}>
        <h2 className="mb-3 font-semibold">Funnel (leads dated in this range)</h2>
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
        <h2 className="mb-2 font-semibold">Telecallers ({formatDay(from)} – {formatDay(to)})</h2>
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
        <h2 className="mb-2 font-semibold">Calls against target</h2>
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
                          <span className="tabular-nums">
                            {c.calls} / {c.target}
                          </span>
                          {c.calls < c.target && c.day !== today && (
                            <span className="ml-1 text-xs text-red-600 tabular-nums">−{c.target - c.calls}</span>
                          )}
                          {c.reason && <div className="text-xs text-zinc-500">“{c.reason}”</div>}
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
        <div className="mb-3 flex flex-wrap gap-1 rounded-lg bg-zinc-100 p-1 text-sm dark:bg-zinc-900">
          {BY.map((b) => (
            <Link
              key={b.key}
              href={qs({ by: b.key })}
              className={`rounded-md px-3 py-1.5 ${by === b.key ? "bg-white font-medium shadow-sm dark:bg-zinc-700" : "text-zinc-600 dark:text-zinc-400"}`}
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
    </div>
  );
}

function Tile({ label, value, red }: { label: string; value: number; red?: boolean }) {
  return (
    <div className={card}>
      <div className="text-xs uppercase tracking-wide text-zinc-500">{label}</div>
      <div className={`mt-1 text-2xl font-semibold tabular-nums ${red ? "text-red-600" : ""}`}>{n(value)}</div>
    </div>
  );
}

function Age({ label, value, red }: { label: string; value: number; red?: boolean }) {
  return (
    <div>
      <div className={`text-2xl font-semibold tabular-nums ${red && value ? "text-red-600" : ""}`}>{n(value)}</div>
      <div className="text-xs text-zinc-500">{label}</div>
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
