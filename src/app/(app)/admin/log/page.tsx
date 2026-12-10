import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AutoForm } from "@/app/(app)/leads/unassigned/auto-form";
import { PageSkeleton } from "@/components/page-skeleton";
import { n, PageTitle } from "@/components/ui";
import { getLog, isLogKind, LOG_KINDS, logUsers, type LogRow } from "@/lib/admin/log";
import { requireUser } from "@/lib/dal";
import { formatDay, istDate } from "@/lib/day";

export const metadata: Metadata = { title: "Activity log · Rite Solar Lead CRM" };

type SP = Promise<{ day?: string; who?: string; what?: string; lead?: string; page?: string }>;

export default function LogPage({ searchParams }: { searchParams: SP }) {
  return (
    <main className="mx-auto w-full max-w-7xl px-6 pb-6">
      <Suspense fallback={<PageSkeleton />}>
        <Body searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const time = new Intl.DateTimeFormat("en-IN", { timeStyle: "short", timeZone: "Asia/Kolkata" });
const LABEL = Object.fromEntries(LOG_KINDS.map((k) => [k.key, k.label])) as Record<string, string>;
const TONE: Record<string, string> = {
  call: "bg-blue-50 text-blue-700",
  assigned: "bg-violet-50 text-violet-700",
  status_changed: "bg-amber-50 text-amber-800",
  edited: "bg-zinc-100 text-zinc-700",
  created: "bg-green-50 text-green-700",
  marked_done: "bg-green-50 text-green-700",
  reopened: "bg-amber-50 text-amber-800",
  reappeared: "bg-zinc-100 text-zinc-700",
  import: "bg-sky-50 text-sky-700",
  export: "bg-sky-50 text-sky-700",
};
const field = "rounded-lg border border-zinc-200 bg-white px-2 py-1.5 text-sm";

async function Body({ searchParams }: { searchParams: SP }) {
  await requireUser("admin");
  const sp = await searchParams;
  const today = istDate();
  const day = sp.day && /^\d{4}-\d{2}-\d{2}$/.test(sp.day) && sp.day <= today ? sp.day : today;
  const who = sp.who === "system" ? 0 : Number(sp.who) > 0 ? Number(sp.who) : null;
  const kind = isLogKind(sp.what) ? sp.what : null;
  const leadId = Number(sp.lead) > 0 ? Math.floor(Number(sp.lead)) : null;
  const page = Math.max(1, Math.floor(Number(sp.page)) || 1);
  const size = 100;

  const [log, people] = await Promise.all([getLog({ day, userId: who, kind, leadId }, page, size), logUsers()]);
  const names = new Map(people.map((p) => [String(p.id), p.name]));
  const pages = Math.max(1, Math.ceil(log.total / size));

  const href = (over: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const cur: Record<string, string | null> = {
      day: day === today ? null : day,
      who: sp.who ?? null,
      what: kind,
      lead: leadId ? String(leadId) : null,
      page: null,
      ...over,
    };
    for (const [k, v] of Object.entries(cur)) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `/admin/log?${s}` : "/admin/log";
  };

  return (
    <>
      <PageTitle
        title="Activity log"
        sub="Everything that happened in the CRM, newest first: calls saved, leads assigned, status changes, edits, imports and exports."
      />

      <AutoForm className="mt-4 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs text-zinc-500">
          Day
          <input type="date" name="day" defaultValue={day} max={today} className={field} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-zinc-500">
          Who
          <select name="who" defaultValue={sp.who ?? ""} className={`${field} w-48`}>
            <option value="">Everyone</option>
            <option value="system">System (sheet refresh, nightly jobs)</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {p.role === "manager" ? "Calling Manager" : p.role === "admin" ? "Admin" : "Telecaller"}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-zinc-500">
          What
          <select name="what" defaultValue={kind ?? ""} className={`${field} w-52`}>
            <option value="">Everything ({n(Object.values(log.byKind).reduce((a, b) => a + (b ?? 0), 0))})</option>
            {LOG_KINDS.map((k) => (
              <option key={k.key} value={k.key}>
                {k.label} ({n(log.byKind[k.key] ?? 0)})
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-zinc-500">
          Lead ID
          <input type="number" name="lead" defaultValue={leadId ?? ""} placeholder="Any" min={1} className={`${field} w-28`} />
        </label>
        <div className="ml-auto flex items-center gap-2 self-end">
          <Link href={href({ day: prevDay(day) })} className="btn-ghost">
            ← Day before
          </Link>
          {day < today && (
            <Link href={href({ day: nextDay(day) === today ? null : nextDay(day) })} className="btn-ghost">
              Next day →
            </Link>
          )}
        </div>
      </AutoForm>

      <p className="mt-3 text-sm text-zinc-500">
        {formatDay(day, true)} · {n(log.total)} {log.total === 1 ? "entry" : "entries"}
        {pages > 1 && ` · page ${page} of ${pages}`}
      </p>

      <div className="mt-2 overflow-x-auto rounded-2xl border border-zinc-100 bg-white shadow-sm">
        <table className="w-full text-sm">
          <thead className="bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500">
            <tr>
              <th className="px-3 py-2 w-20">Time</th>
              <th className="px-3 py-2 w-40">Who</th>
              <th className="px-3 py-2 w-36">What</th>
              <th className="px-3 py-2 w-48">Lead</th>
              <th className="px-3 py-2">Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {log.rows.map((r, i) => (
              <tr key={i} className="align-top">
                <td className="px-3 py-2 whitespace-nowrap text-zinc-500">{time.format(r.at)}</td>
                <td className="px-3 py-2">{r.userName ?? <span className="text-zinc-400">System</span>}</td>
                <td className="px-3 py-2">
                  <span className={`rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap ${TONE[r.kind] ?? ""}`}>
                    {LABEL[r.kind] ?? r.kind}
                  </span>
                </td>
                <td className="px-3 py-2">
                  {r.leadId ? (
                    <Link href={`/leads/${r.leadId}`} className="text-blue-700 hover:underline">
                      {r.leadName || "—"} <span className="text-xs text-zinc-400">#{r.leadId}</span>
                    </Link>
                  ) : (
                    <span className="text-zinc-400">—</span>
                  )}
                </td>
                <td className="max-w-xl px-3 py-2">
                  <Details r={r} names={names} />
                </td>
              </tr>
            ))}
            {!log.rows.length && (
              <tr>
                <td colSpan={5} className="px-3 py-8 text-center text-zinc-500">
                  Nothing logged for this day with these filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {pages > 1 && (
        <div className="mt-3 flex items-center justify-end gap-2">
          {page > 1 && (
            <Link href={href({ page: String(page - 1) })} className="btn-ghost">
              ← Newer
            </Link>
          )}
          {page < pages && (
            <Link href={href({ page: String(page + 1) })} className="btn-ghost">
              Older →
            </Link>
          )}
        </div>
      )}
    </>
  );
}

const prevDay = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
const nextDay = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** The change in words: "old → new", with telecaller ids shown as names for assignments. */
function Details({ r, names }: { r: LogRow; names: Map<string, string> }) {
  const name = (v: string | null) => (v && r.kind === "assigned" ? (names.get(v) ?? v) : v);
  const oldV = name(r.oldValue);
  const newV = name(r.newValue);
  const text =
    oldV && newV ? `${oldV} → ${newV}` : r.kind === "assigned" && newV ? `To ${newV}` : (newV ?? oldV ?? "");
  const short = text.length > 220 ? `${text.slice(0, 220)}…` : text;
  return (
    <span className="break-words text-zinc-700" title={text.length > 220 ? text : undefined}>
      {short || <span className="text-zinc-400">—</span>}
    </span>
  );
}
