import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { and, eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { AppHeader } from "@/components/app-header";
import { Alert, n } from "@/components/ui";
import { db, users } from "@/db";
import { requireUser } from "@/lib/dal";
import { isDay } from "@/lib/assign/rules";
import { formatDay, istDate } from "@/lib/day";
import { ALL_TABS, getAllMine, getQueue, isAllTab, myDateRange } from "@/lib/queue/service";
import { Fig, LeadTable, Sep } from "../parts";
import { DateFields } from "./date-fields";

export const metadata: Metadata = { title: "All my leads · Rite Solar Lead CRM" };

type SP = Promise<{ tab?: string; user?: string; q?: string; page?: string; by?: string; from?: string; to?: string; saved?: string }>;
const PAGE = 100;

export default function AllMyLeadsPage({ searchParams }: { searchParams: SP }) {
  return (
    <main className="mx-auto w-full max-w-7xl p-6">
      <Suspense fallback={<div className="h-10" />}>
        <AppHeader />
      </Suspense>
      <Suspense fallback={<p className="mt-6 text-sm text-zinc-500">Loading your leads…</p>}>
        <Body searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Body({ searchParams }: { searchParams: SP }) {
  const me = await requireUser("telecaller", "manager", "admin");
  const sp = await searchParams;
  // As on My queue: a manager or admin may look at one telecaller's leads (?user=ID). Read-only.
  const viewing = me.role === "telecaller" ? null : Number(sp.user) || null;
  if (me.role !== "telecaller" && !viewing) redirect("/assign");
  const owner = viewing
    ? (await db.select({ id: users.id, name: users.name }).from(users).where(and(eq(users.id, viewing), eq(users.role, "telecaller"))))[0]
    : null;
  if (viewing && !owner) notFound();

  const userId = owner?.id ?? me.id;
  const tab = isAllTab(sp.tab) ? sp.tab : "all";
  const q = (sp.q ?? "").trim().slice(0, 100);
  const page = Math.max(1, Math.floor(Number(sp.page)) || 1);
  const day = istDate();
  // Date filter: lead date or last called; a bad or reversed range is ignored rather than showing nothing.
  const by = sp.by === "called" ? "called" : "lead";
  let from = isDay(sp.from) ? sp.from : null;
  let to = isDay(sp.to) ? sp.to : null;
  if (from && to && from > to) [from, to] = [to, from];
  // From/To start filled with the whole range her leads cover. Sent back unchanged, that range is no filter at all,
  // so a plain search still finds never-called leads and sheet dates typed in the future.
  const ranges = await myDateRange(userId);
  const fullTo = ranges[by].to && ranges[by].to! > day ? day : ranges[by].to;
  if (from === ranges[by].from && to === fullTo) from = to = null;
  const [today, all] = await Promise.all([getQueue(userId, day), getAllMine(userId, tab, q, { by, from, to }, page, PAGE)]);
  const filtered = !!(q || from || to);

  const total = all.counts[tab];
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const href = (t: string, p = 1, keep = true) => {
    const s = new URLSearchParams({
      ...(owner ? { user: String(owner.id) } : {}),
      ...(t === "all" ? {} : { tab: t }),
      ...(keep && q ? { q } : {}),
      ...(keep && (from || to) ? { by, ...(from ? { from } : {}), ...(to ? { to } : {}) } : {}),
      ...(p > 1 ? { page: String(p) } : {}),
    });
    return `/queue/all${s.size ? `?${s}` : ""}`;
  };
  const pct = today.target ? Math.min(100, Math.round((today.callsMade / today.target) * 100)) : 0;

  return (
    <div className="mt-6 space-y-5">
      {owner && (
        <div>
          <Link href="/assign" className="text-sm text-zinc-500 hover:underline">
            ← Assign today
          </Link>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-zinc-900">{owner.name}&apos;s leads</h1>
          <p className="text-sm text-zinc-500">Every lead she has. You are viewing it; nothing here changes her list.</p>
        </div>
      )}

      {/* Same card as My queue, but counting every lead she has. */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-2xl border border-zinc-100 bg-white p-4 shadow-sm">
        <Fig label="Date" value={formatDay(day, true)} />
        <Sep />
        <Fig label="All my leads" value={n(all.counts.all)} sub={`${n(today.todaysCalls)} left to call today`} />
        <Sep />
        {/* Every lead she rang today, once each — new or old, hers or not. */}
        <Fig label="Called today" value={n(today.calledToday)} sub="leads, new or old" />
        <Sep />
        <Fig label="Daily target" value={n(today.target)} />
        <div className="ml-auto min-w-64 flex-1">
          <div className="text-sm">
            Calls made: <b>{today.callsMade}</b> / {today.target}
          </div>
          <div className="mt-1 h-2 rounded bg-zinc-200">
            <div className="h-2 rounded bg-green-600" style={{ width: `${pct}%` }} />
          </div>
        </div>
      </div>


      {sp.saved && (
        <Alert tone="green">Call saved. That was the last lead in this list{pages > 1 && page < pages ? " on this page; press Next → below for more" : ""}.</Alert>
      )}

      <form method="get" className="flex flex-wrap items-center gap-2">
        {owner && <input type="hidden" name="user" value={owner.id} />}
        {tab !== "all" && <input type="hidden" name="tab" value={tab} />}
        <input
          type="search"
          name="q"
          defaultValue={q}
          placeholder="Search name, mobile or district"
          aria-label="Search my leads"
          className="field w-full max-w-xs"
        />
        <DateFields by={by} from={from} to={to} ranges={ranges} today={day} />
        <button className="btn">Show</button>
        {filtered && (
          <>
            <Link href={href(tab, 1, false)} className="px-2 text-sm text-zinc-500 hover:underline">
              Clear
            </Link>
            <span className="text-sm text-zinc-500">
              {n(total)} {total === 1 ? "lead" : "leads"}
              {q && <> matching &quot;{q}&quot;</>}
              {(from || to) && (
                <>
                  {" "}
                  · {by === "called" ? "last called" : "lead date"} {from ? formatDay(from) : "…"} – {to ? formatDay(to) : "today"}
                </>
              )}
            </span>
          </>
        )}
      </form>

      <div className="tabs">
        {ALL_TABS.map((t) => (
          <Link key={t.key} href={href(t.key)} className={`tab ${tab === t.key ? "tab-on" : ""}`}>
            {t.label} ({n(all.counts[t.key])})
          </Link>
        ))}
      </div>

      <LeadTable leads={all.leads} dayStart={today.dayStart} nextCol topScroll />

      {pages > 1 && (
        <div className="flex items-center justify-between text-sm text-zinc-500">
          <span>
            Showing {n((page - 1) * PAGE + 1)}–{n(Math.min(page * PAGE, total))} of {n(total)}
          </span>
          <span className="flex items-center gap-3">
            {page > 1 && (
              <Link href={href(tab, page - 1)} className="btn-ghost btn-sm">
                ← Previous
              </Link>
            )}
            <span>
              Page {page} of {pages}
            </span>
            {page < pages && (
              <Link href={href(tab, page + 1)} className="btn-ghost btn-sm">
                Next →
              </Link>
            )}
          </span>
        </div>
      )}
    </div>
  );
}
