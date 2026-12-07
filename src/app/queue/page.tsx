import type { Metadata } from "next";
import Link from "next/link";
import { Fragment, Suspense } from "react";
import { AppHeader } from "@/components/app-header";
import { n, tableWrap, tbodyCls, td, th, theadCls } from "@/components/ui";
import { and, eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { db, users } from "@/db";
import { requireUser } from "@/lib/dal";
import { formatDay, istDate } from "@/lib/day";
import { getQueue, type QueueLead } from "@/lib/queue/service";
import { Shortfall } from "./shortfall";

export const metadata: Metadata = { title: "Queue · Rite Solar Lead CRM" };

type SP = Promise<{ tab?: string; user?: string }>;
type Queue = Awaited<ReturnType<typeof getQueue>>;

export default function QueuePage({ searchParams }: { searchParams: SP }) {
  return (
    <main className="mx-auto w-full max-w-7xl p-6">
      <Suspense fallback={<div className="h-10" />}>
        <AppHeader />
      </Suspense>
      <Suspense fallback={<p className="mt-6 text-sm text-zinc-500">Loading your list…</p>}>
        <Body searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const time = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const date = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", timeZone: "Asia/Kolkata" });

async function Body({ searchParams }: { searchParams: SP }) {
  const me = await requireUser("telecaller", "manager", "admin");
  const { tab = "today", user } = await searchParams;
  // A manager or admin opens a telecaller's list from Assign today (?user=ID) to see what she has to call. Read-only.
  const viewing = me.role === "telecaller" ? null : Number(user) || null;
  if (me.role !== "telecaller" && !viewing) redirect("/assign");
  const day = istDate();
  const owner = viewing
    ? (await db.select({ id: users.id, name: users.name }).from(users).where(and(eq(users.id, viewing), eq(users.role, "telecaller"))))[0]
    : null;
  if (viewing && !owner) notFound();
  const q = await getQueue(owner?.id ?? me.id, day);
  const link = (t: string) => {
    const p = new URLSearchParams({ ...(owner ? { user: String(owner.id) } : {}), ...(t === "today" ? {} : { tab: t }) });
    return `/queue${p.size ? `?${p}` : ""}`;
  };
  const pct = q.target ? Math.min(100, Math.round((q.callsMade / q.target) * 100)) : 0;
  const s = q.sections;

  const tabs = [
    { key: "today", label: "Today's calls", count: q.todaysCalls },
    ...q.tabs.map((t) => ({ key: t.key, label: t.label, count: t.leads.length })),
    { key: "done", label: "Marked as done", count: q.done.length },
  ];

  return (
    <div className="mt-6 space-y-5">
      {owner && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <Link href="/assign" className="text-sm text-zinc-500 hover:underline">
              ← Assign today
            </Link>
            <h1 className="mt-1 text-2xl font-semibold">{owner.name}&apos;s list</h1>
            <p className="text-sm text-zinc-500">What she has to call today, in her order. You are viewing it; nothing here changes her list.</p>
          </div>
          <Link
            href={`/assign/assigned?user=${owner.id}`}
            className="btn-ghost"
          >
            Leads given to her today →
          </Link>
        </div>
      )}
      {/* Target card: one row */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border border-zinc-200 bg-white shadow-sm p-4 dark:border-zinc-800">
        <Fig label="Date" value={formatDay(day, true)} />
        <Sep />
        <Fig
          label="Assigned leads"
          value={n(q.todaysCalls)}
          sub={`${q.counts.callbacks} callbacks · ${q.counts.left} from yesterday${q.counts.newToday ? ` · ${q.counts.newToday} new today` : ""}`}
        />
        <Sep />
        <Fig label="Daily target" value={n(q.target)} />
        <div className="ml-auto min-w-64 flex-1">
          <div className="text-sm">
            Calls made: <b>{q.callsMade}</b> / {q.target}
          </div>
          <div className="mt-1 h-2 rounded bg-zinc-200 dark:bg-zinc-700">
            <div className="h-2 rounded bg-green-600" style={{ width: `${pct}%` }} />
          </div>
        </div>
      </div>

      {!owner && q.callsMade < q.target && <Shortfall reason={q.shortfallReason} />}

      {/* Counter tiles */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="Carried over" value={s.overdue.length} red={s.overdue.length > 0} />
        <Tile label="Callbacks due today" value={s.dueToday.length} />
        <Tile label="Appointments to confirm" value={s.confirm.length} />
        <Tile label="New leads" value={s.fresh.length} />
      </div>

      <div className="tabs">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={link(t.key)}
            className={`tab ${tab === t.key ? "tab-on" : ""}`}
          >
            {t.label} ({t.count})
          </Link>
        ))}
      </div>

      {tab === "today" ? (
        <TodayList q={q} />
      ) : (
        <LeadTable
          leads={tab === "done" ? q.done : (q.tabs.find((t) => t.key === tab)?.leads ?? [])}
          dayStart={q.dayStart}
          nextCol
        />
      )}
    </div>
  );
}

function TodayList({ q }: { q: Queue }) {
  const s = q.sections;
  const sections = [
    { key: "saved", title: "Saved, not finished", leads: s.savedNotDone, red: false },
    { key: "overdue", title: "1 · Carried-over callbacks", leads: s.overdue, red: true },
    { key: "due", title: "2 · Callbacks due today", leads: s.dueToday, red: false },
    { key: "confirm", title: "3 · Confirm tomorrow's appointments", leads: s.confirm, red: false },
    { key: "new", title: "4 · New leads", leads: s.fresh, red: false },
  ].filter((x) => x.leads.length || x.key !== "saved");

  // The target line falls after this many items; anything below it carries over to tomorrow.
  const remaining = Math.max(0, q.target - q.callsMade);
  let before = 0;
  return (
    <div className="space-y-5">
      {sections.map((sec) => {
        const lineAt = remaining - before;
        before += sec.leads.length;
        return (
          <section key={sec.key}>
            <h2 className={`mb-2 text-sm font-semibold ${sec.red && sec.leads.length ? "text-red-600" : ""}`}>
              {sec.title} ({sec.leads.length})
            </h2>
            <LeadTable
              leads={sec.leads}
              dayStart={q.dayStart}
              lineAt={lineAt >= 0 && lineAt < sec.leads.length ? lineAt : undefined}
              target={q.target}
              nextCol={sec.key !== "new"}
            />
          </section>
        );
      })}
    </div>
  );
}

function LeadTable({
  leads,
  dayStart,
  lineAt,
  target,
  nextCol,
}: {
  leads: QueueLead[];
  dayStart: Date;
  lineAt?: number;
  target?: number;
  nextCol?: boolean;
}) {
  if (!leads.length) return <p className="text-sm text-zinc-500">None.</p>;
  const head = ["Name", "Mobile", "District", "Source", "Bill ₹", "Last outcome", nextCol ? "Next call" : "Assigned"];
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
          {leads.map((l, i) => (
            <Fragment key={l.id}>
              {i === lineAt && (
                <tr>
                  <td colSpan={7} className="border-t-2 border-dashed border-red-500 px-3 py-1 text-xs text-red-600">
                    Target line ({target}): leads below this carry over to tomorrow
                  </td>
                </tr>
              )}
              <tr>
                <td className={td}>
                  <Link href={`/leads/${l.id}`} className="font-medium text-blue-700 hover:underline dark:text-blue-400">
                    {l.name ?? "Unnamed lead"}
                  </Link>
                  {l.lastCalledAt && l.lastCalledAt >= dayStart && (
                    <span className="ml-2 rounded bg-green-100 px-1.5 py-0.5 text-xs font-medium text-green-800">
                      ✓ Called
                    </span>
                  )}
                  {l.status === "New" && l.assignedAt && l.assignedAt < dayStart && (
                    <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800">
                      Left from {date.format(l.assignedAt)}
                    </span>
                  )}
                </td>
                <td className={`${td} tabular-nums`}>{l.mobile}</td>
                <td className={td}>{l.district ?? "—"}</td>
                <td className={td}>{l.source ?? "—"}</td>
                <td className={`${td} tabular-nums`}>{l.bill ? n(Number(l.bill)) : ""}</td>
                <td className={td}>{l.lastOutcome ?? (l.status === "New" ? "Not called yet" : "—")}</td>
                <td className={td}>
                  {nextCol
                    ? l.apptSlot
                      ? `Appointment tomorrow, ${l.apptSlot}`
                      : l.nextCallAt
                        ? `${date.format(l.nextCallAt)} ${time.format(l.nextCallAt)}`
                        : "—"
                    : l.assignedAt
                      ? date.format(l.assignedAt)
                      : "—"}
                </td>
              </tr>
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Fig({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div>
      <div className="text-xs uppercase tracking-wide text-zinc-500">{label}</div>
      <div className="text-lg font-semibold tabular-nums">{value}</div>
      {sub && <div className="text-xs text-zinc-500">{sub}</div>}
    </div>
  );
}

const Sep = () => <div className="hidden h-10 w-px bg-zinc-200 sm:block dark:bg-zinc-700" />;

function Tile({ label, value, red }: { label: string; value: number; red?: boolean }) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white shadow-sm p-3 dark:border-zinc-800">
      <div className="text-xs uppercase tracking-wide text-zinc-500">{label}</div>
      <div className={`mt-1 text-2xl font-semibold tabular-nums ${red ? "text-red-600" : ""}`}>{n(value)}</div>
    </div>
  );
}
