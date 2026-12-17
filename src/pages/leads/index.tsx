import { Link, useSearchObject, useServerData } from "@/router";
import { Suspense, useState } from "react";
import { BulkDeleteBar, RowCheck } from "@/components/bulk-delete";
import { ScrollTable } from "@/components/scroll-table";
import { PageTitle, n, tableWrap, tbodyCls, td, th, theadCls } from "@/components/ui";
import { formatDay } from "@/lib/day";
import { PageSkeleton } from "@/components/page-skeleton";
import { AutoForm } from "./auto-form";
import { SearchBox } from "./search-box";
import { SheetDownloadButton } from "./sheet-download-button";
import { STATUSES, type LeadsSearch } from "./filter-options";
import { loadLeadsPage } from "./data";
import { LeadsSwitch } from "./leads-switch";

const TITLE = "Leads · Rite Solar Lead CRM";

const PAGE = 100;
type SP = LeadsSearch;

const fieldCls = "shrink-0 rounded-md border border-zinc-300 px-2 py-1.5 dark:border-zinc-700 dark:bg-zinc-900";

export default function LeadsPage() {
  const searchParams = useSearchObject<SP>();
  return (
    <main className="mx-auto w-full max-w-7xl px-6 pb-6">
      <title>{TITLE}</title>
      <PageTitle title="Leads" />
      <LeadsSwitch on="leads" />
      <Suspense fallback={<PageSkeleton />}>
        <Body searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

function Body({ searchParams }: { searchParams: SP }) {
  const sp = searchParams;
  const {
    tab, page, status, from, to, closeness, filtered,
    unassignedCount, allCount, noNumberCount, total, rows, sources, dists, batchList, tcs,
    SHEETS, EMPLOYEE_SOURCE, UNMAPPED_SOURCE, canAdd,
  } = useServerData(loadLeadsPage, sp);
  // When the filters are cleared (✕ Clear), draw the filter bar afresh so every field shows empty again.
  const [wasFiltered, setWasFiltered] = useState(filtered);
  const [formKey, setFormKey] = useState(0);
  if (wasFiltered !== filtered) {
    setWasFiltered(filtered);
    if (!filtered) setFormKey((k) => k + 1);
  }

  const qs = (o: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams();
    const merged = { tab, q: sp.q, source: sp.source, district: sp.district, batch: sp.batch, status: sp.status, owner: sp.owner, from, to, ...o };
    for (const [k, v] of Object.entries(merged)) if (v !== undefined && v !== "" && v !== null) p.set(k, String(v));
    return `?${p}`;
  };
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const showOwner = tab !== "unassigned";
  const head = ["", "Lead ID", "Lead date", "Name", tab === "nonum" ? "Written in the file" : "Mobile", "District", "Source", "Employee / FE / CP", "Units", "Bill ₹", ...(showOwner ? ["Status", "Telecaller"] : [])];

  return (
    <div className="mt-4 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="tabs w-fit">
        {[
          { k: "unassigned", l: `Unassigned leads (${n(unassignedCount)})` },
          { k: "all", l: `All leads (${n(allCount)})` },
          { k: "nonum", l: `Needs a number (${n(noNumberCount)})` },
        ].map((t) => (
          <Link key={t.k} href={qs({ tab: t.k, page: undefined })} className={`tab ${tab === t.k ? "tab-on" : ""}`}>
            {t.l}
          </Link>
        ))}
      </div>
      <div className="flex shrink-0 items-start gap-2">
          {canAdd && (
            <Link href="/leads/add" className="btn" title="Add one lead by hand, e.g. from a field executive, with its appointment">
              + Add lead
            </Link>
          )}
          {/* The two Google Sheets, rebuilt from the CRM in their own layout (every lead, all states). */}
          {(Object.keys(SHEETS) as (keyof typeof SHEETS)[]).map((k) => (
            <SheetDownloadButton
              key={k}
              href={`/api/leads/unassigned/sheet-download?sheet=${k}`}
              label={SHEETS[k].button}
              title={`Download "${SHEETS[k].title}" as Excel, in the Google Sheet's layout, with every lead as the app has it now`}
            />
          ))}
      </div>
      </div>

      <AutoForm key={formKey} className="flex flex-wrap items-center gap-2 text-sm">
        <input type="hidden" name="tab" value={tab} />
        <SearchBox className={`${fieldCls} ${tab === "unassigned" ? "w-64" : "w-44"} pr-8`} />
        <select name="source" defaultValue={sp.source ?? ""} className={`${fieldCls} w-28`}>
          <option value="">All sources</option>
          {[...new Set([...sources.map((s) => s.s), EMPLOYEE_SOURCE])]
            .filter((s) => s && s !== UNMAPPED_SOURCE)
            .sort((a, b) => a.localeCompare(b))
            .map((s) => (
              <option key={s}>{s}</option>
            ))}
          {sources.some((s) => s.s === UNMAPPED_SOURCE) && <option>{UNMAPPED_SOURCE}</option>}
        </select>
        <select name="district" defaultValue={sp.district ?? ""} className={`${fieldCls} w-28`}>
          <option value="">All districts</option>
          <option value="unmapped">Unmapped</option>
          {dists.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        <select name="batch" defaultValue={sp.batch ?? ""} className={`${fieldCls} w-28`}>
          <option value="">All batches</option>
          {batchList.map((b) => (
            <option key={b.id} value={b.id}>
              {b.no}
            </option>
          ))}
        </select>
        {tab !== "unassigned" && (
          <>
            <select name="status" defaultValue={status ?? ""} className={`${fieldCls} w-28`}>
              <option value="">All statuses</option>
              {STATUSES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            <select name="owner" defaultValue={sp.owner ?? ""} className={`${fieldCls} w-32`}>
              <option value="">All telecallers</option>
              <option value="none">Not assigned</option>
              {tcs.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </>
        )}
        <span className="shrink-0 text-zinc-500" title="Lead date">Date</span>
        <input type="date" name="from" defaultValue={from ?? ""} aria-label="Lead date from" className={`${fieldCls} w-[8.5rem]`} />
        <span className="text-zinc-500">to</span>
        <input type="date" name="to" defaultValue={to ?? ""} aria-label="Lead date to" className={`${fieldCls} w-[8.5rem]`} />
        {filtered && (
          <Link href={`/leads/unassigned?tab=${tab}`} className="shrink-0 text-zinc-500 hover:underline">
            ✕ Clear
          </Link>
        )}
      </AutoForm>

      {tab === "nonum" ? (
        <p className="text-sm text-zinc-500">
          {n(total)} leads whose mobile number in the file could not be read. Nothing was thrown away: open a lead, check
          what was written, and type the right number under <b>Fix the number</b>. It then joins the unassigned leads.
        </p>
      ) : (
        <p className="text-sm text-zinc-500">
          {n(total)} leads · {closeness ? "closest names first" : "newest first"}.
          {tab === "unassigned" && (
            <>
              {" "}Leads are given out from{" "}
              <Link href="/assign" className="underline">
                Assign today
              </Link>
              .
            </>
          )}
        </p>
      )}

      <div className="flex items-center justify-between gap-3">
        <BulkDeleteBar />
        {/* Every lead matching these filters (all pages), as a formatted Excel file. */}
        <a
          href={`/api/leads/unassigned/export${qs({ page: undefined })}`}
          download
          className="btn-ghost shrink-0"
          title="Download every lead matching these filters as an Excel file"
        >
          ⬇ Export Excel ({n(total)})
        </a>
      </div>
      <ScrollTable className={tableWrap}>
        <table className="w-full min-w-[64rem] text-sm">
          <thead className={theadCls}>
            <tr>
              {head.map((h, i) => (
                <th key={i} className={th}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className={tbodyCls}>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={`${td} w-8`}>
                  <RowCheck id={r.id} />
                </td>
                <td className={`${td} whitespace-nowrap tabular-nums text-zinc-500`}>{r.code ?? r.id}</td>
                <td className={`${td} whitespace-nowrap`}>{r.leadDate ? formatDay(r.leadDate) : "—"}</td>
                <td className={td}>
                  <Link href={`/leads/${r.id}`} className="text-blue-700 hover:underline dark:text-blue-400">
                    {r.name ?? r.first ?? "Unnamed lead"}
                  </Link>
                </td>
                <td className={`${td} tabular-nums`}>
                  {r.mobile ?? <span className="text-amber-700 dark:text-amber-400">{r.mobileRaw ?? "(blank)"}</span>}
                </td>
                <td className={td}>
                  {r.district ?? (r.districtRaw ? <span className="text-amber-600">{r.districtRaw} ?</span> : "—")}
                </td>
                <td className={td}>{r.source === UNMAPPED_SOURCE ? "—" : r.source}</td>
                <td className={td}>{r.referrer ?? ""}</td>
                <td className={`${td} tabular-nums`}>{r.units ?? ""}</td>
                <td className={`${td} tabular-nums`}>{r.bill ? n(Number(r.bill)) : ""}</td>
                {showOwner && (
                  <>
                    <td className={`${td} whitespace-nowrap`}>{r.status}</td>
                    <td className={td}>{r.owner ?? <span className="text-zinc-400">Not assigned</span>}</td>
                  </>
                )}
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={head.length} className="px-3 py-6 text-center text-zinc-500">
                  No leads match.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </ScrollTable>

      {pages > 1 && (
        <div className="flex items-center justify-end gap-3 text-sm">
          {page > 1 && (
            <Link href={qs({ page: page - 1 })} className="underline">
              ← Previous
            </Link>
          )}
          <span className="text-zinc-500">
            Page {n(page)} of {n(pages)}
          </span>
          {page < pages && (
            <Link href={qs({ page: page + 1 })} className="underline">
              Next →
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
