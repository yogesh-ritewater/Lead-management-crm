import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AppHeader } from "@/components/app-header";
import { n } from "@/components/ui";
import { and, eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { db, users } from "@/db";
import { requireUser } from "@/lib/dal";
import { formatDay, istDate } from "@/lib/day";
import { getQueue } from "@/lib/queue/service";
import { Fig, LeadTable, Sep } from "./parts";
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
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-zinc-900">{owner.name}&apos;s list</h1>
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
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-2xl border border-zinc-100 bg-white shadow-sm p-4 dark:border-zinc-800">
        <Fig label="Date" value={formatDay(day, true)} />
        <Sep />
        <Fig
          label="Assigned leads"
          value={n(q.todaysCalls)}
          sub={`${q.counts.callbacks} callbacks · ${q.counts.left} from yesterday${q.counts.newToday ? ` · ${q.counts.newToday} new today` : ""}`}
        />
        <Sep />
        {/* Every lead she rang today, once each — new or old, hers or not. */}
        <Fig label="Called today" value={n(q.calledToday)} sub="leads, new or old" />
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

  return (
    <div className="space-y-5">
      {sections.map((sec) => {
        return (
          <section key={sec.key}>
            <h2 className={`mb-2 text-sm font-semibold ${sec.red && sec.leads.length ? "text-red-600" : ""}`}>
              {sec.title} ({sec.leads.length})
            </h2>
            <LeadTable
              leads={sec.leads}
              dayStart={q.dayStart}
              nextCol={sec.key !== "new"}
            />
          </section>
        );
      })}
    </div>
  );
}

