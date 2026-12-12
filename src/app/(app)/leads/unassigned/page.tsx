import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { asc, desc, eq, sql } from "drizzle-orm";
import { db, districts, imports, leads, users } from "@/db";
import { BulkDeleteBar, RowCheck } from "@/components/bulk-delete";
import { ScrollTable } from "@/components/scroll-table";
import { PageTitle, n, tableWrap, tbodyCls, td, th, theadCls } from "@/components/ui";
import { requireUser } from "@/lib/dal";
import { SHEETS } from "@/lib/sheet-export/service";
import { districtOptions, inState } from "@/lib/state";
import { formatDay } from "@/lib/day";
import { EMPLOYEE_SOURCE, referrerName, sourceGroup, UNMAPPED_SOURCE } from "@/lib/lead-source";
import { PageSkeleton } from "@/components/page-skeleton";
import { AutoForm } from "./auto-form";
import { SearchBox } from "./search-box";
import { SheetDownloadButton } from "./sheet-download-button";
import { leadsFilter, STATUSES, type LeadsSearch } from "./filters";

export const metadata: Metadata = { title: "Leads · Rite Solar Lead CRM" };

const PAGE = 100;
type SP = Promise<LeadsSearch>;

const fieldCls = "shrink-0 rounded-md border border-zinc-300 px-2 py-1.5 dark:border-zinc-700 dark:bg-zinc-900";

export default function LeadsPage({ searchParams }: { searchParams: SP }) {
  return (
    <main className="mx-auto w-full max-w-7xl px-6 pb-6">
      <PageTitle title="Leads" />
      <Suspense fallback={<PageSkeleton />}>
        <Body searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Body({ searchParams }: { searchParams: SP }) {
  await requireUser("manager", "admin");
  const sp = await searchParams;
  const { tab, page, status, from, to, unassigned, noNumber, everyLead, base, closeness, where, filtered } = await leadsFilter(sp);

  const [unassignedCount, allCount, noNumberCount, total, rows, sources, dists, batchList, tcs] = await Promise.all([
    db.$count(leads, unassigned),
    db.$count(leads, everyLead),
    db.$count(leads, noNumber),
    db.$count(leads, where),
    db
      .select({
        id: leads.id,
        code: leads.sheetLeadId,
        name: leads.consumerName,
        first: leads.firstName,
        mobile: leads.mobile,
        mobileRaw: leads.mobileRaw,
        district: districts.name,
        districtRaw: leads.districtRaw,
        source: sourceGroup,
        // Employee who referred it / FE who brought it (Employee referral and FE leads only).
        referrer: referrerName,
        leadDate: leads.leadDate,
        units: leads.units,
        bill: leads.billAmount,
        status: leads.status,
        owner: users.name,
      })
      .from(leads)
      .leftJoin(districts, eq(districts.id, leads.districtId))
      .leftJoin(users, eq(users.id, leads.ownerId))
      .where(where)
      .orderBy(...(closeness ? [sql`${closeness} desc`] : []), sql`${leads.leadDate} desc nulls last`, desc(leads.id))
      .limit(PAGE)
      .offset((page - 1) * PAGE),
    // Sorted by the selected column's position: Postgres won't match the repeated CASE expression for DISTINCT.
    db.selectDistinct({ s: sourceGroup }).from(leads).where(base).orderBy(sql`1`),
    districtOptions(),
    db.select({ id: imports.id, no: imports.batchNo }).from(imports).where(await inState(imports.stateId)).orderBy(desc(imports.id)).limit(200),
    db.select({ id: users.id, name: users.name }).from(users).where(eq(users.role, "telecaller")).orderBy(asc(users.name)),
  ]);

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
          {/* The two Google Sheets, rebuilt from the CRM in their own layout (every lead, all states). */}
          {(Object.keys(SHEETS) as (keyof typeof SHEETS)[]).map((k) => (
            <SheetDownloadButton
              key={k}
              href={`/leads/unassigned/sheet-download?sheet=${k}`}
              label={SHEETS[k].button}
              title={`Download "${SHEETS[k].title}" as Excel, in the Google Sheet's layout, with every lead as the app has it now`}
            />
          ))}
      </div>
      </div>

      <AutoForm className="flex flex-wrap items-center gap-2 text-sm">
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
          // A full page load, so the search box empties too.
          <a href={`/leads/unassigned?tab=${tab}`} className="shrink-0 text-zinc-500 hover:underline">
            ✕ Clear
          </a>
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
          href={`/leads/unassigned/export${qs({ page: undefined })}`}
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
