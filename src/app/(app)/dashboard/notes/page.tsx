// Daily notes: what each telecaller wrote for a day (optional), with her calls against target. Manager and admin only.
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageTitle, tableWrap, tbodyCls, td, th, theadCls } from "@/components/ui";
import { PageSkeleton } from "@/components/page-skeleton";
import { requireUser } from "@/lib/dal";
import { dayNotes } from "@/lib/dashboard/service";
import { formatDay, istDate } from "@/lib/day";

export const metadata: Metadata = { title: "Daily notes · Rite Solar Lead CRM" };

type SP = Promise<{ day?: string }>;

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
  const day = sp.day && /^\d{4}-\d{2}-\d{2}$/.test(sp.day) && sp.day <= today ? sp.day : today;
  const list = await dayNotes(day);
  const written = list.filter((r) => r.note).length;

  return (
    <>
      <PageTitle title="Daily notes" sub={`${formatDay(day, true)} · ${written} of ${list.length} telecallers wrote a note`} />
      <form className="mt-4 flex flex-wrap items-center gap-2 text-sm">
        <Link href={`/dashboard/notes?day=${shift(day, -1)}`} className="btn-ghost btn-sm">
          ← Previous day
        </Link>
        <input
          type="date"
          name="day"
          defaultValue={day}
          max={today}
          className="rounded-md border border-zinc-300 px-2 py-1 dark:border-zinc-700 dark:bg-zinc-900"
        />
        <button className="btn-ghost btn-sm">Show</button>
        {day < today && (
          <Link href={`/dashboard/notes?day=${shift(day, 1)}`} className="btn-ghost btn-sm">
            Next day →
          </Link>
        )}
        {day !== today && (
          <Link href="/dashboard/notes" className="text-zinc-500 hover:underline">
            Today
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
            {list.map((r) => (
              <tr key={r.name}>
                <td className={`${td} align-top font-medium`}>{r.name}</td>
                <td className={`${td} align-top tabular-nums ${!r.onLeave && r.calls < r.target ? "text-red-600" : ""}`}>
                  {r.onLeave ? <span className="text-zinc-500">Leave</span> : `${r.calls} / ${r.target}`}
                </td>
                <td className={`${td} whitespace-pre-line`}>{r.note ?? <span className="text-zinc-400">—</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
