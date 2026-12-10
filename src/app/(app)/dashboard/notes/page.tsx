// Daily notes: what each telecaller wrote, 10 days at a time, latest day first. Manager and admin only.
import type { Metadata } from "next";
import Link from "next/link";
import { Fragment, Suspense } from "react";
import { and, asc, eq } from "drizzle-orm";
import { PageTitle, tableWrap, tbodyCls, td, th, theadCls } from "@/components/ui";
import { PageSkeleton } from "@/components/page-skeleton";
import { db, users } from "@/db";
import { requireUser } from "@/lib/dal";
import { notesRange } from "@/lib/dashboard/service";
import { formatDay, istDate } from "@/lib/day";

export const metadata: Metadata = { title: "Daily notes · Rite Solar Lead CRM" };

type SP = Promise<{ day?: string; user?: string }>;
const DAYS = 10;

export default function NotesPage({ searchParams }: { searchParams: SP }) {
  return (
    <main className="mx-auto w-full max-w-5xl px-6 pb-6">
      <Suspense fallback={<PageSkeleton />}>
        <Body searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const shift = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

async function Body({ searchParams }: { searchParams: SP }) {
  await requireUser("manager", "admin");
  const sp = await searchParams;
  const today = istDate();
  // "day" = the newest day shown; the 9 days before it come below.
  const to = sp.day && /^\d{4}-\d{2}-\d{2}$/.test(sp.day) && sp.day <= today ? sp.day : today;
  const from = shift(to, -(DAYS - 1));
  const userId = Number(sp.user) || null;
  const [list, tcs] = await Promise.all([
    notesRange(from, to, userId),
    db.select({ id: users.id, name: users.name }).from(users)
      .where(and(eq(users.role, "telecaller"), eq(users.isActive, true))).orderBy(asc(users.name)),
  ]);
  const written = list.filter((r) => r.note).length;
  const days = [...new Set(list.map((r) => r.day))];
  const qs = (day: string) => `/dashboard/notes?${new URLSearchParams({ day, ...(userId ? { user: String(userId) } : {}) })}`;
  const field = "rounded-md border border-zinc-300 px-2 py-1 dark:border-zinc-700 dark:bg-zinc-900";

  return (
    <>
      <PageTitle
        title="Daily notes"
        sub={`${formatDay(from)} – ${formatDay(to)} · ${written} note${written === 1 ? "" : "s"}`}
      />
      <form className="mt-4 flex flex-wrap items-center gap-2 text-sm">
        <Link href={qs(shift(to, -DAYS))} className="btn-ghost btn-sm">
          ← Older
        </Link>
        <input type="date" name="day" defaultValue={to} max={today} aria-label="Up to day" className={field} />
        <select name="user" defaultValue={userId ?? ""} className={field}>
          <option value="">All telecallers</option>
          {tcs.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <button className="btn-ghost btn-sm">Show</button>
        {to < today && (
          <Link href={qs(shift(to, DAYS) > today ? today : shift(to, DAYS))} className="btn-ghost btn-sm">
            Newer →
          </Link>
        )}
        {(to !== today || userId) && (
          <Link href="/dashboard/notes" className="text-zinc-500 hover:underline">
            Latest
          </Link>
        )}
      </form>
      <div className={`${tableWrap} mt-4`}>
        <table className="w-full text-sm">
          <thead className={theadCls}>
            <tr>
              <th className={th}>Telecaller</th>
              <th className={th}>Calls / target</th>
              <th className={`${th} w-full`}>Note</th>
            </tr>
          </thead>
          <tbody className={tbodyCls}>
            {days.map((d) => (
              <Fragment key={d}>
                <tr className="bg-zinc-50">
                  <td colSpan={3} className={`${td} text-xs font-semibold text-zinc-600`}>
                    {d === today ? "Today · " : ""}
                    {formatDay(d, true)}
                  </td>
                </tr>
                {list
                  .filter((r) => r.day === d)
                  .map((r) => (
                    <tr key={`${d}-${r.userId}`}>
                      <td className={`${td} align-top font-medium`}>{r.name}</td>
                      <td
                        className={`${td} align-top tabular-nums ${!r.onLeave && r.calls < r.target && d !== today ? "text-red-600" : ""}`}
                      >
                        {r.onLeave ? <span className="text-zinc-500">Leave</span> : `${r.calls} / ${r.target}`}
                      </td>
                      <td className={`${td} whitespace-pre-line`}>{r.note ?? <span className="text-zinc-400">—</span>}</td>
                    </tr>
                  ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
