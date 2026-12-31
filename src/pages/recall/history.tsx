import { Suspense, useState, useTransition } from "react";
import { Link, useServerData } from "@/router";
import { n, tbodyCls, td, th, theadCls } from "@/components/ui";
import { formatDay } from "@/lib/day";
import type { RecallBatch, RecallBatchLead, RecallResultKey } from "@/lib/recall/history";
import { loadRecallBatch, loadRecallHistory } from "./data";

const STEP = 20;
const RESULTS: { key: RecallResultKey; label: string; tone: string }[] = [
  { key: "called", label: "Called", tone: "text-green-700" },
  { key: "waiting", label: "To call", tone: "text-blue-700" },
  { key: "missed", label: "Not called", tone: "text-red-700" },
  { key: "back", label: "Taken back", tone: "text-amber-800" },
];

/** Below the table: one line per day leads were given. Open a day for its assignments, "dates of the leads (telecaller)"; click one for its leads. */
export function RecallHistory() {
  return (
    <aside aria-label="Recall history" className="mt-6 rounded-xl border border-zinc-100 bg-white shadow-sm">
      <h2 className="border-b border-zinc-200 px-4 py-3 font-semibold text-zinc-900">Recall history</h2>
      <Suspense fallback={<p className="px-4 py-3 text-sm text-zinc-500">Loading…</p>}>
        <Entries />
      </Suspense>
    </aside>
  );
}

/** Dates of the leads given: one day, or the first and last. */
const leadDates = (b: RecallBatch) =>
  !b.from || !b.to ? "no lead date" : b.from === b.to ? formatDay(b.from) : `${formatDay(b.from)} to ${formatDay(b.to)}`;

function Entries() {
  const [limit, setLimit] = useState(STEP);
  const { total, batches } = useServerData(loadRecallHistory, limit);
  const [open, setOpen] = useState<RecallBatch | null>(null);
  const [busy, start] = useTransition();
  if (!batches.length) return <p className="px-4 py-3 text-sm text-zinc-500">No old leads have been given out yet.</p>;
  const days = [...new Set(batches.map((b) => b.on))];
  return (
    <>
      <div className="max-h-[70vh] overflow-y-auto">
        {days.map((d) => (
          <details key={d} className="group border-b border-zinc-100 last:border-b-0">
            <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-2.5 text-sm font-medium text-zinc-900 hover:bg-blue-50 [&::-webkit-details-marker]:hidden">
              <span aria-hidden className="text-zinc-500 transition-transform group-open:rotate-90">
                ›
              </span>
              {formatDay(d, true)}
            </summary>
            <ul className="divide-y divide-zinc-100 border-t border-zinc-100 bg-zinc-50">
              {batches
                .filter((b) => b.on === d)
                .map((b) => (
                  <li key={`${b.at}|${b.userId}`}>
                    <button type="button" onClick={() => setOpen(b)} title="Show these leads" className="flex w-full justify-between gap-2 py-2.5 pl-9 pr-4 text-left text-sm text-zinc-700 hover:bg-blue-50">
                      <span>
                        {leadDates(b)} ({b.name})
                      </span>
                      <span className="whitespace-nowrap text-xs text-zinc-500">{b.time}</span>
                    </button>
                  </li>
                ))}
            </ul>
          </details>
        ))}
      </div>
      {total > days.length && (
        <button type="button" disabled={busy} onClick={() => start(() => setLimit(limit + STEP))} className="w-full border-t border-zinc-200 px-4 py-2.5 text-sm text-blue-700 hover:underline">
          {busy ? "Loading…" : `Show older (${n(total - days.length)} more days)`}
        </button>
      )}
      {open && <BatchDialog batch={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function BatchDialog({ batch: b, onClose }: { batch: RecallBatch; onClose: () => void }) {
  return (
    <div role="dialog" aria-modal aria-label={`Recall leads given to ${b.name}`} className="fixed inset-0 z-30 flex items-center justify-center bg-black/40 p-4" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col rounded-xl bg-white shadow-xl">
        <div className="border-b border-zinc-200 p-4">
          <h2 className="text-lg font-semibold">
            {n(b.given)} old leads given to {b.name}
          </h2>
          <p className="mt-1 text-sm text-zinc-600">
            Given on {formatDay(b.on, true)}, {b.time}, by {b.by ?? "System"} · to call on {formatDay(b.day, true)}
          </p>
        </div>
        <div className="overflow-auto">
          <Suspense fallback={<p className="p-4 text-sm text-zinc-500">Loading…</p>}>
            <BatchLeads at={b.at} userId={b.userId} />
          </Suspense>
        </div>
        <div className="flex justify-end border-t border-zinc-200 p-4">
          <button type="button" className="btn-ghost" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

const detail = (l: RecallBatchLead) =>
  l.result === "called" ? ` · ${l.outcome} · ${l.when}` : l.result === "back" ? ` · ${l.when}${l.backBy ? ` by ${l.backBy}` : ""}` : "";

function BatchLeads({ at, userId }: { at: string; userId: number }) {
  const leads = useServerData(loadRecallBatch, at, userId);
  return (
    <table className="w-full text-sm">
      <thead className={`${theadCls} sticky top-0`}>
        <tr>
          {["Lead ID", "Name", "Mobile", "District", "Source", "Before with", "Result"].map((h) => (
            <th key={h} className={th}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className={tbodyCls}>
        {leads.map((l) => {
          const r = RESULTS.find((x) => x.key === l.result)!;
          return (
            <tr key={l.id}>
              <td className={`${td} tabular-nums`}>
                <Link href={`/leads/${l.id}`} className="text-blue-700 hover:underline">
                  {l.id}
                </Link>
              </td>
              <td className={td}>{l.name ?? "—"}</td>
              <td className={`${td} tabular-nums`}>{l.mobile ?? "—"}</td>
              <td className={td}>{l.district ?? "—"}</td>
              <td className={td}>{l.source}</td>
              <td className={td}>{l.before ?? "Unassigned"}</td>
              <td className={td}>
                <span className={r.tone}>{r.label}</span>
                {detail(l)}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
