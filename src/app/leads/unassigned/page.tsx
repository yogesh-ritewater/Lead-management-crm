import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { and, asc, desc, eq, inArray, isNotNull, isNull, type SQL } from "drizzle-orm";
import { db, districts, imports, leads } from "@/db";
import { AppHeader } from "@/components/app-header";
import { BulkDeleteBar, RowCheck } from "@/components/bulk-delete";
import { ScrollTable } from "@/components/scroll-table";
import { PageTitle, n, tableWrap, tbodyCls, td, th, theadCls } from "@/components/ui";
import { requireUser } from "@/lib/dal";
import { districtOptions, inState } from "@/lib/state";
import { formatDay } from "@/lib/day";

export const metadata: Metadata = { title: "Unassigned leads · Rite Solar Lead CRM" };

const PAGE = 100;
const LAST = 1000;

type SP = Promise<{ tab?: string; source?: string; district?: string; batch?: string; page?: string }>;

export default function UnassignedPage({ searchParams }: { searchParams: SP }) {
  return (
    <main className="mx-auto w-full max-w-7xl p-6">
      <Suspense fallback={<div className="h-10" />}>
        <AppHeader />
      </Suspense>
      <PageTitle title="Unassigned leads" />
      <Suspense fallback={<p className="mt-6 text-sm text-zinc-500">Loading…</p>}>
        <Body searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Body({ searchParams }: { searchParams: SP }) {
  await requireUser("manager", "admin");
  const sp = await searchParams;
  const tab = sp.tab === "all" || sp.tab === "nonum" ? sp.tab : "last";
  const page = Math.max(1, Number(sp.page) || 1);
  const districtId = Number(sp.district) || null;
  const batchId = Number(sp.batch) || null;

  // Leads whose number could not be read are kept apart until someone types the right number.
  const st = await inState();
  const unassigned = and(isNull(leads.ownerId), eq(leads.status, "New"), isNotNull(leads.mobile), isNull(leads.repeatOf), st);
  const noNumber = and(isNull(leads.mobile), st);
  const base = tab === "nonum" ? noNumber : unassigned;
  const filters: SQL[] = [];
  if (sp.source) filters.push(eq(leads.leadSource, sp.source));
  if (districtId) filters.push(eq(leads.districtId, districtId));
  if (batchId) filters.push(eq(leads.importId, batchId));
  const order = [desc(leads.leadDate), desc(leads.id)];

  // "Last 1,000" = the newest 1,000 unassigned leads; filters then work inside that set.
  const scope =
    tab === "last"
      ? inArray(
          leads.id,
          db
            .select({ id: leads.id })
            .from(leads)
            .where(base)
            .orderBy(...order)
            .limit(LAST),
        )
      : base;
  const where = and(scope, ...filters);

  const [allCount, noNumberCount, total, rows, sources, dists, batchList] = await Promise.all([
    db.$count(leads, unassigned),
    db.$count(leads, noNumber),
    db.$count(leads, where),
    db
      .select({
        id: leads.id,
        name: leads.consumerName,
        first: leads.firstName,
        mobile: leads.mobile,
        mobileRaw: leads.mobileRaw,
        district: districts.name,
        districtRaw: leads.districtRaw,
        source: leads.leadSource,
        leadDate: leads.leadDate,
        units: leads.units,
        bill: leads.billAmount,
      })
      .from(leads)
      .leftJoin(districts, eq(districts.id, leads.districtId))
      .where(where)
      .orderBy(...order)
      .limit(PAGE)
      .offset((page - 1) * PAGE),
    db.selectDistinct({ s: leads.leadSource }).from(leads).where(base).orderBy(asc(leads.leadSource)),
    districtOptions(),
    db.select({ id: imports.id, no: imports.batchNo }).from(imports).where(await inState(imports.stateId)).orderBy(desc(imports.id)).limit(200),
  ]);

  const qs = (o: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams();
    const merged = { tab, source: sp.source, district: sp.district, batch: sp.batch, ...o };
    for (const [k, v] of Object.entries(merged)) if (v !== undefined && v !== "" && v !== null) p.set(k, String(v));
    return `?${p}`;
  };
  const pages = Math.max(1, Math.ceil(total / PAGE));

  return (
    <div className="mt-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="tabs">
          {[
            { k: "last", l: `Last ${n(LAST)} leads` },
            { k: "all", l: `All leads (${n(allCount)})` },
            { k: "nonum", l: `Needs a number (${n(noNumberCount)})` },
          ].map((t) => (
            <Link
              key={t.k}
              href={qs({ tab: t.k, page: undefined })}
              className={`tab ${tab === t.k ? "tab-on" : ""}`}
            >
              {t.l}
            </Link>
          ))}
        </div>
        <form className="flex items-center gap-2 text-sm">
          <input type="hidden" name="tab" value={tab} />
          <select
            name="source"
            defaultValue={sp.source ?? ""}
            className="rounded-md border border-zinc-300 px-2 py-1.5 dark:border-zinc-700 dark:bg-zinc-900"
          >
            <option value="">All sources</option>
            {sources
              .filter((s) => s.s)
              .map((s) => (
                <option key={s.s}>{s.s}</option>
              ))}
          </select>
          <select
            name="district"
            defaultValue={sp.district ?? ""}
            className="rounded-md border border-zinc-300 px-2 py-1.5 dark:border-zinc-700 dark:bg-zinc-900"
          >
            <option value="">All districts</option>
            {dists.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
          <select
            name="batch"
            defaultValue={sp.batch ?? ""}
            className="rounded-md border border-zinc-300 px-2 py-1.5 dark:border-zinc-700 dark:bg-zinc-900"
          >
            <option value="">All batches</option>
            {batchList.map((b) => (
              <option key={b.id} value={b.id}>
                {b.no}
              </option>
            ))}
          </select>
          <button className="btn">Filter</button>
          {(sp.source || sp.district || sp.batch) && (
            <Link href={`?tab=${tab}`} className="text-zinc-500 hover:underline">
              ✕ Clear
            </Link>
          )}
        </form>
      </div>

      {tab === "nonum" ? (
        <p className="text-sm text-zinc-500">
          {n(total)} leads whose mobile number in the file could not be read. Nothing was thrown away: open a lead, check
          what was written, and type the right number under <b>Fix the number</b>. It then joins the unassigned leads.
        </p>
      ) : (
        <p className="text-sm text-zinc-500">
          {n(total)} leads · newest first. Leads are given out from{" "}
          <Link href="/assign" className="underline">
            Assign today
          </Link>
          .
        </p>
      )}

      <BulkDeleteBar />
      <ScrollTable className={tableWrap}>
        <table className="w-full text-sm">
          <thead className={theadCls}>
            <tr>
              {["", "Lead ID", "Lead date", "Name", tab === "nonum" ? "Written in the file" : "Mobile", "District", "Source", "Units", "Bill ₹"].map((h) => (
                <th key={h} className={th}>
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
                <td className={`${td} tabular-nums text-zinc-500`}>{r.id}</td>
                <td className={td}>{r.leadDate ? formatDay(r.leadDate) : "—"}</td>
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
                <td className={td}>{r.source ?? "—"}</td>
                <td className={`${td} tabular-nums`}>{r.units ?? ""}</td>
                <td className={`${td} tabular-nums`}>{r.bill ? n(Number(r.bill)) : ""}</td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={9} className="px-3 py-6 text-center text-zinc-500">
                  No unassigned leads match.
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
            Page {page} of {pages}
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
