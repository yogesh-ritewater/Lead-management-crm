// Pieces shared by My queue and All my leads, so both pages look exactly the same.
import Link from "next/link";
import { Fragment } from "react";
import { ScrollTable } from "@/components/scroll-table";
import { n, tableWrap, th, theadCls } from "@/components/ui";
import type { QueueLead } from "@/lib/queue/service";

export const time = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
export const date = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", timeZone: "Asia/Kolkata" });

const dash = <span className="text-zinc-300 dark:text-zinc-600">—</span>;
const cell = "truncate px-3 py-1.5 align-middle";
// Stage, outcome and remarks show in full: the text wraps onto more lines instead of being cut with "…".
const wrap = "whitespace-normal break-words px-3 py-1.5 align-middle";

/**
 * Fixed column widths, sized to what each column holds, so every table on the page lines up the same way.
 * Long text is cut with "…" and shown in full on hover.
 */
const COLS = (nextCol?: boolean) => [
  { label: "Name", w: "w-[15%]" },
  { label: "Mobile", w: "w-[8.5rem]" },
  { label: "District", w: "w-[9%]" },
  { label: "Source", w: "w-[7%]" },
  { label: "Bill ₹", w: "w-[6rem]", right: true },
  { label: "Stage", w: "w-[12%]" },
  { label: "Last outcome", w: "w-[9%]" },
  { label: "Remarks", w: "" },
  { label: nextCol ? "Next call" : "Assigned", w: nextCol ? "w-[11rem]" : "w-[6rem]" },
];

export function LeadTable({
  leads,
  dayStart,
  nextCol,
  topScroll,
}: {
  leads: QueueLead[];
  dayStart: Date;
  nextCol?: boolean;
  /** Add the thin scrollbar above the table (right-hand 30%) for long lists. */
  topScroll?: boolean;
}) {
  const Wrap = topScroll ? ScrollTable : "div";
  if (!leads.length) return <p className="text-sm text-zinc-500">None.</p>;
  const cols = COLS(nextCol);
  const next = (l: QueueLead) =>
    nextCol
      ? l.apptSlot
        ? `Appt tomorrow, ${l.apptSlot}`
        : l.nextCallAt
          ? `${date.format(l.nextCallAt)}, ${time.format(l.nextCallAt)}`
          : null
      : l.assignedAt
        ? date.format(l.assignedAt)
        : null;
  return (
    <Wrap className={tableWrap}>
      <table className="w-full min-w-[64rem] table-fixed text-[13px]">
        <colgroup>
          {cols.map((c) => (
            <col key={c.label} className={c.w} />
          ))}
        </colgroup>
        <thead className={`${theadCls} border-b border-zinc-200 dark:border-zinc-700`}>
          <tr className="divide-x divide-zinc-200 dark:divide-zinc-700">
            {cols.map((c) => (
              <th key={c.label} className={`${th} truncate !px-3 !text-[11px] ${c.right ? "text-right" : ""}`}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-200 dark:divide-zinc-700">
          {leads.map((l) => {
            const called = l.lastCalledAt && l.lastCalledAt >= dayStart;
            const left = l.status === "New" && l.assignedAt && l.assignedAt < dayStart;
            const outcome = l.lastOutcome ?? (l.status === "New" ? "Not called yet" : null);
            const nx = next(l);
            return (
              <Fragment key={l.id}>
                <tr className="divide-x divide-zinc-200 hover:bg-blue-50/40 dark:divide-zinc-700 dark:hover:bg-zinc-800/50">
                  <td className={wrap}>
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                      <Link
                        href={`/leads/${l.id}`}
                        className={`break-words font-medium hover:underline ${l.name ? "text-blue-700 dark:text-blue-400" : "italic text-zinc-500"}`}
                      >
                        {l.name ?? "Unnamed lead"}
                      </Link>
                      {called && <span className="shrink-0 rounded bg-green-100 px-1.5 text-xs font-medium text-green-800">✓ Called</span>}
                      {left && (
                        <span className="shrink-0 rounded bg-amber-100 px-1.5 text-xs text-amber-800">
                          From {date.format(l.assignedAt!)}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className={`${cell} tabular-nums`}>{l.mobile ?? dash}</td>
                  <td className={cell} title={l.district ?? undefined}>{l.district ?? dash}</td>
                  <td className={cell}>{l.source ?? dash}</td>
                  <td className={`${cell} text-right tabular-nums`}>{l.bill ? n(Number(l.bill)) : dash}</td>
                  <td className={wrap}>{l.stage ?? dash}</td>
                  <td className={`${wrap} ${l.lastOutcome ? "" : "text-zinc-500"}`}>
                    {outcome ?? dash}
                  </td>
                  <td className={`${wrap} text-zinc-600 dark:text-zinc-400`}>
                    {l.remarks ?? dash}
                  </td>
                  <td className={`${cell} tabular-nums`} title={nx ?? undefined}>{nx ?? dash}</td>
                </tr>
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </Wrap>
  );
}

export function Fig({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div>
      <div className="text-xs uppercase tracking-wide text-zinc-500">{label}</div>
      <div className="text-lg font-semibold tabular-nums">{value}</div>
      {sub && <div className="text-xs text-zinc-500">{sub}</div>}
    </div>
  );
}

export const Sep = () => <div className="hidden h-10 w-px bg-zinc-200 sm:block dark:bg-zinc-700" />;
