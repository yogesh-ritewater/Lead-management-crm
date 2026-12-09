import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { and, asc, eq } from "drizzle-orm";
import { db, users } from "@/db";
import { AppHeader } from "@/components/app-header";
import { PageTitle, n, tableWrap, tbodyCls, td, th, theadCls } from "@/components/ui";
import { isDay } from "@/lib/assign/rules";
import { assignedOn } from "@/lib/assign/service";
import { requireUser } from "@/lib/dal";
import { formatDay, istDate } from "@/lib/day";

export const metadata: Metadata = { title: "Assigned leads · Rite Solar Lead CRM" };

type SP = Promise<{ day?: string; user?: string; page?: string }>;

const PER_PAGE = 200;

export default function AssignedPage({ searchParams }: { searchParams: SP }) {
  return (
    <main className="mx-auto w-full max-w-7xl p-6">
      <Suspense fallback={<div className="h-10" />}>
        <AppHeader />
      </Suspense>
      <Suspense fallback={<p className="mt-6 text-sm text-zinc-500">Loading…</p>}>
        <Body searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const time = new Intl.DateTimeFormat("en-IN", { timeStyle: "short", timeZone: "Asia/Kolkata" });
const field = "rounded-md border border-zinc-300 px-2 py-1.5 text-sm";

async function Body({ searchParams }: { searchParams: SP }) {
  await requireUser("manager", "admin");
  const sp = await searchParams;
  const today = istDate();
  const day = isDay(sp.day) && sp.day <= today ? sp.day : today;
  const userId = Number(sp.user) || null;
  const page = Math.max(1, Math.floor(Number(sp.page)) || 1);

  const [{ rows, perPerson, total }, tcs] = await Promise.all([
    assignedOn(day, userId, page, PER_PAGE),
    db
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(and(eq(users.role, "telecaller")))
      .orderBy(asc(users.name)),
  ]);
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  const qs = (p: number) => `/assign/assigned?${new URLSearchParams({ day, ...(userId ? { user: String(userId) } : {}), page: String(p) })}`;
  const names = new Map(tcs.map((t) => [t.id, t.name]));

  return (
    <div className="space-y-5">
      <div className="mt-4 text-sm">
        <Link href="/assign" className="text-zinc-500 hover:underline">
          ← Assign today
        </Link>
      </div>
      <PageTitle title="Who got which leads" sub={`${formatDay(day, true)} · ${n(total)} leads given out`} />

      <form method="get" className="flex flex-wrap items-end gap-3 rounded-2xl border border-zinc-100 bg-white p-4 shadow-sm">
        <label className="text-sm">
          <span className="block text-xs text-zinc-500">Day assigned</span>
          <input type="date" name="day" defaultValue={day} max={today} className={field} />
        </label>
        <label className="text-sm">
          <span className="block text-xs text-zinc-500">Telecaller</span>
          <select name="user" defaultValue={userId ?? ""} className={field}>
            <option value="">Everyone</option>
            {tcs.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <button className="btn">Show</button>
      </form>

      {perPerson.length > 0 && (
        <div className="flex flex-wrap gap-3">
          {perPerson.map((p) => (
            <Link
              key={p.id}
              href={`/assign/assigned?day=${day}&user=${p.id}`}
              className={`rounded-xl border bg-white px-4 py-3 shadow-sm hover:border-blue-300 ${p.id === userId ? "border-blue-400 ring-1 ring-blue-200" : "border-zinc-200"}`}
            >
              <div className="text-xs uppercase tracking-wide text-zinc-500">{p.name}</div>
              <div className="text-xl font-semibold text-blue-900">{n(p.n)}</div>
            </Link>
          ))}
        </div>
      )}

      {pages > 1 && (
        <div className="flex items-center justify-between text-sm text-zinc-500">
          <span>
            Showing {n((page - 1) * PER_PAGE + 1)}–{n(Math.min(page * PER_PAGE, total))} of {n(total)}
          </span>
          <span className="space-x-3">
            {page > 1 && (
              <Link href={qs(page - 1)} className="text-blue-700 hover:underline">
                ← Previous
              </Link>
            )}
            <span>
              Page {page} of {pages}
            </span>
            {page < pages && (
              <Link href={qs(page + 1)} className="text-blue-700 hover:underline">
                Next →
              </Link>
            )}
          </span>
        </div>
      )}

      {rows.length === 0 ? (
        <p className="text-sm text-zinc-500">No leads were given out on this day{userId ? " to this telecaller" : ""}.</p>
      ) : (
        <div className={tableWrap}>
          <table className="w-full text-sm">
            <thead className={theadCls}>
              <tr>
                {["Time", "Given to", "By", "Lead ID", "Name", "Mobile", "District", "Lead date", "Source", "Status now"].map((h) => (
                  <th key={h} className={th}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className={tbodyCls}>
              {rows.map((r, i) => (
                <tr key={`${r.leadId}-${i}`}>
                  <td className={`${td} tabular-nums text-zinc-500`}>{time.format(r.at)}</td>
                  <td className={`${td} font-medium`}>{r.to}</td>
                  <td className={td}>{r.by ?? "System"}</td>
                  <td className={td}>
                    <Link href={`/leads/${r.leadId}`} className="text-blue-700 hover:underline">
                      {r.leadId}
                    </Link>
                  </td>
                  <td className={td}>{r.name ?? "—"}</td>
                  <td className={`${td} tabular-nums`}>{r.mobile ?? "—"}</td>
                  <td className={td}>{r.district ?? "—"}</td>
                  <td className={`${td} tabular-nums`}>{r.leadDate ? formatDay(r.leadDate) : "—"}</td>
                  <td className={td}>{r.source ?? "—"}</td>
                  <td className={td}>
                    {r.status}
                    {r.nowWithId !== r.toId && (
                      <span className="ml-1 text-xs text-amber-700">
                        · now {r.nowWithId ? `with ${names.get(r.nowWithId) ?? "someone else"}` : "unassigned"}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
