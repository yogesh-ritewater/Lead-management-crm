import { Link, useSearchObject, useServerData } from "@/router";
import { Suspense } from "react";
import { Alert, PageTitle } from "@/components/ui";
import { rangeLabel } from "@/lib/assign/rules";
import { formatDay } from "@/lib/day";
import { AssignTable } from "./assign-table";
import { PageSkeleton } from "@/components/page-skeleton";
import { loadAssignPage } from "./data";

const TITLE = "Assign today · Rite Solar Lead CRM";

type SP = { from?: string; to?: string; for?: string };

export default function AssignPage() {
  const searchParams = useSearchObject<SP>();
  return (
    <main className="mx-auto w-full max-w-7xl px-6 pb-6">
      <title>{TITLE}</title>
      <Suspense fallback={<PageSkeleton />}>
        <AssignBody searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const field = "w-40 rounded-md border border-zinc-300 px-2 py-1.5 text-sm text-zinc-700";

function AssignBody({ searchParams }: { searchParams: SP }) {
  const sp = searchParams;
  const { day, which, tomorrow, range, error, rows, avail, calling } = useServerData(loadAssignPage, { from: sp.from, to: sp.to, for: sp.for });
  const hasRange = !!(range.from || range.to);
  // Same dates, other day.
  const forLink = (w: "today" | "tomorrow") => {
    const q = new URLSearchParams();
    if (sp.from) q.set("from", sp.from);
    if (sp.to) q.set("to", sp.to);
    if (w === "tomorrow") q.set("for", "tomorrow");
    const s = q.toString();
    return s ? `/assign?${s}` : "/assign";
  };
  const tab = (on: boolean) =>
    `rounded-md px-3 py-1.5 text-sm font-medium ${on ? "bg-blue-600 text-white" : "text-zinc-600 hover:bg-zinc-100"}`;

  return (
    <>
      <PageTitle
        title={which === "tomorrow" ? "Assign for tomorrow" : "Assign today"}
        sub={
          <>
            {formatDay(day, true)} · <b className="font-semibold text-blue-600">{avail.total.toLocaleString("en-IN")}</b>{" "}
            unassigned leads {error ? "across all dates" : rangeLabel(range)}
          </>
        }
      />

      <div className="mt-4 inline-flex gap-1 rounded-lg border border-zinc-200 bg-white p-1 shadow-sm">
        <Link href={forLink("today")} className={tab(which === "today")}>
          Today
        </Link>
        <Link href={forLink("tomorrow")} className={tab(which === "tomorrow")}>
          Tomorrow · {formatDay(tomorrow, true)}
        </Link>
      </div>

      <form
        method="get"
        className="mt-4 flex flex-wrap items-end gap-x-4 gap-y-2 rounded-xl border border-zinc-100 bg-white px-4 py-3 shadow-sm"
      >
        <div className="mr-4 self-center">
          <div className="text-sm font-semibold text-zinc-900">Lead date</div>
          <div className="text-xs text-zinc-500">Give out only leads that came in on these dates</div>
        </div>
        <label className="text-sm">
          <span className="mb-0.5 block text-xs text-zinc-600">From</span>
          <input type="date" name="from" defaultValue={sp.from ?? ""} max={day} className={field} />
        </label>
        <label className="text-sm">
          <span className="mb-0.5 block text-xs text-zinc-600">To</span>
          <input type="date" name="to" defaultValue={sp.to ?? ""} max={day} className={field} />
        </label>
        {which === "tomorrow" && <input type="hidden" name="for" value="tomorrow" />}
        <div className="hidden h-9 w-px self-center bg-zinc-200 sm:block" />
        <button className="btn">Apply</button>
        {(hasRange || error) && (
          <Link href={which === "tomorrow" ? "/assign?for=tomorrow" : "/assign"} className="self-center text-sm text-zinc-500 hover:underline">
            Clear dates
          </Link>
        )}
        <Link href="/dashboard/notes" className="btn-ghost ml-auto self-center" title="What each telecaller wrote, day by day">
          📝 Daily notes
        </Link>
        {!error && avail.noDate > 0 && (
          <span className="basis-full text-xs text-zinc-500">
            Includes {avail.noDate.toLocaleString("en-IN")} leads with no lead date: they count as unmapped, like leads with no
            district.
          </span>
        )}
      </form>

      {error && (
        <div className="mt-4">
          <Alert tone="red">{error} Showing all dates until it is fixed.</Alert>
        </div>
      )}

      <AssignTable
        key={`${which}|${range.from}|${range.to}|${!!error}`}
        which={which}
        rows={rows}
        calling={calling}
        avail={avail}
        range={error ? { from: null, to: null } : range}
      />
    </>
  );
}
