import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Alert, PageTitle } from "@/components/ui";
import { rangeLabel, readRange } from "@/lib/assign/rules";
import { availability, getPlan, nowCalling } from "@/lib/assign/service";
import { requireUser } from "@/lib/dal";
import { formatDay, istDate } from "@/lib/day";
import { AssignTable } from "./assign-table";
import { PageSkeleton } from "@/components/page-skeleton";

export const metadata: Metadata = { title: "Assign today · Rite Solar Lead CRM" };

type SP = Promise<{ from?: string; to?: string }>;

export default function AssignPage({ searchParams }: { searchParams: SP }) {
  return (
    <main className="mx-auto w-full max-w-7xl px-6 pb-6">
      <Suspense fallback={<PageSkeleton />}>
        <AssignBody searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const field = "w-40 rounded-md border border-zinc-300 px-2 py-1.5 text-sm text-zinc-700";

async function AssignBody({ searchParams }: { searchParams: SP }) {
  await requireUser("manager", "admin");
  const sp = await searchParams;
  const { range, error } = readRange(sp.from, sp.to);
  const day = istDate();
  const [{ rows }, avail, calling] = await Promise.all([
    getPlan(day),
    availability(error ? { from: null, to: null } : range),
    nowCalling(day),
  ]);
  const hasRange = !!(range.from || range.to);

  return (
    <>
      <PageTitle
        title="Assign today"
        sub={
          <>
            {formatDay(day, true)} · <b className="font-semibold text-blue-600">{avail.total.toLocaleString("en-IN")}</b>{" "}
            unassigned leads {error ? "across all dates" : rangeLabel(range)}
          </>
        }
      />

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
        <div className="hidden h-9 w-px self-center bg-zinc-200 sm:block" />
        <button className="btn">Apply</button>
        {(hasRange || error) && (
          <Link href="/assign" className="self-center text-sm text-zinc-500 hover:underline">
            Clear dates
          </Link>
        )}
        <Link href="/dashboard/notes" className="btn-ghost ml-auto self-center" title="What each telecaller wrote, day by day">
          📝 Daily notes
        </Link>
        {!error && avail.noDate > 0 && (
          <span className="basis-full text-xs text-zinc-500">
            Includes {avail.noDate.toLocaleString("en-IN")} leads with no lead date: they count as unmapped and are
            shared out like leads with no district.
          </span>
        )}
      </form>

      {error && (
        <div className="mt-4">
          <Alert tone="red">{error} Showing all dates until it is fixed.</Alert>
        </div>
      )}

      <AssignTable
        key={`${range.from}|${range.to}|${!!error}`}
        rows={rows}
        calling={calling}
        avail={avail}
        range={error ? { from: null, to: null } : range}
      />
    </>
  );
}
