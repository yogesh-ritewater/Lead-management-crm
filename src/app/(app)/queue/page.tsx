import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { n } from "@/components/ui";
import { and, eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { db, users } from "@/db";
import { requireUser } from "@/lib/dal";
import { formatDay, istDate } from "@/lib/day";
import { getQueue, pastNotes } from "@/lib/queue/service";
import { Fig, LeadTable, Sep } from "./parts";
import { DayNote } from "./day-note";
import { PageSkeleton } from "@/components/page-skeleton";

export const metadata: Metadata = { title: "Queue · Rite Solar Lead CRM" };

type SP = Promise<{ tab?: string; user?: string }>;
type Queue = Awaited<ReturnType<typeof getQueue>>;

export default function QueuePage({ searchParams }: { searchParams: SP }) {
  return (
    <main className="mx-auto w-full max-w-7xl px-6 pb-6">
      <Suspense fallback={<PageSkeleton />}>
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
  const [q, past] = await Promise.all([getQueue(owner?.id ?? me.id, day), owner ? Promise.resolve([]) : pastNotes(me.id, day)]);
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
        </div>
      )}
      {/* Target card: one row */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-2xl border border-zinc-100 bg-white shadow-sm p-4 dark:border-zinc-800">
        <Fig label="Date" value={formatDay(day, true)} />
        <Sep />
        <Fig
          label="Assigned leads"
          value={n(q.toCall)}
          sub={`${q.counts.callbacks} callbacks · ${q.counts.newToday} new today`}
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

      {owner && q.shortfallReason && (
        <p className="text-sm">
          <span className="text-zinc-500">Her note for today: </span>
          <span className="whitespace-pre-line">{q.shortfallReason}</span>
        </p>
      )}

      {/* One row: tabs on the left, buttons on the right. Text and padding shrink on narrower screens so it
          still fits; only a phone-sized screen lets the buttons drop under the tabs. */}
      <div className="flex flex-wrap items-center justify-between gap-2 lg:flex-nowrap">
        <div className="tabs min-w-0 lg:flex-nowrap">
          {tabs.map((t) => (
            <Link
              key={t.key}
              href={link(t.key)}
              className={`tab px-2 text-xs xl:px-2.5 xl:text-[13px] 2xl:px-3 2xl:text-sm ${tab === t.key ? "tab-on" : ""}`}
            >
              {t.label} ({t.count})
            </Link>
          ))}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <a
            href={`/queue/export?${new URLSearchParams({ tab, ...(owner ? { user: String(owner.id) } : {}) })}`}
            download
            className="btn-ghost px-3 text-xs xl:text-sm"
            title="Download this tab as an Excel file"
          >
            ⬇ Excel
          </a>
          {!owner && <DayNote note={q.shortfallReason} past={past} />}
        </div>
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
  // A lead she calls moves from the first three sections into "Today's made calls".
  // Carried-over callbacks (s.overdue) are hidden for now (user, 9 Dec 2026).
  const sections = [
    { key: "due", title: "1 · Rescheduled calls", leads: s.dueToday, red: false },
    { key: "confirm", title: "2 · Appointment confirmation", leads: s.confirm, red: false },
    { key: "new", title: "3 · New assigned leads", leads: s.fresh, red: false },
    { key: "made", title: "4 · Today's made calls", leads: s.madeToday, red: false },
  ];

  return (
    <div className="space-y-5">
      {sections.map((sec) => {
        return (
          // Click the heading to fold the table away (or open it again); empty sections start folded.
          <details key={sec.key} open={sec.leads.length > 0} className="group">
            <summary
              className={`mb-2 flex w-fit cursor-pointer list-none items-center gap-1.5 rounded-md text-sm font-semibold select-none hover:opacity-80 [&::-webkit-details-marker]:hidden ${
                sec.red && sec.leads.length ? "text-red-600" : ""
              }`}
            >
              <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0 transition-transform group-open:rotate-90" fill="currentColor" aria-hidden>
                <path d="M7.2 4.8a.75.75 0 0 1 1.06 0l4.67 4.67a.75.75 0 0 1 0 1.06l-4.67 4.67a.75.75 0 1 1-1.06-1.06L11.34 10 7.2 5.86a.75.75 0 0 1 0-1.06Z" />
              </svg>
              {sec.title} ({sec.leads.length})
            </summary>
            <LeadTable
              leads={sec.leads}
              dayStart={q.dayStart}
              nextCol={sec.key !== "new"}
            />
          </details>
        );
      })}
    </div>
  );
}

