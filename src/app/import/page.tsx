import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { desc, eq } from "drizzle-orm";
import { db, imports, states, users } from "@/db";
import { AppHeader } from "@/components/app-header";
import { PageTitle } from "@/components/ui";
import { requireUser } from "@/lib/dal";
import { syncConfigured } from "@/lib/gsheet/sync";
import { activeStates, currentStateId, inState } from "@/lib/state";
import { ImportForm } from "./import-form";
import { SheetFetch } from "./sheet-fetch";
import { SyncButton } from "./sync-button";

export const metadata: Metadata = { title: "Import leads · Rite Solar Lead CRM" };

export default function ImportPage() {
  return (
    <main className="mx-auto w-full max-w-6xl p-6">
      <Suspense fallback={<div className="h-10" />}>
        <AppHeader />
      </Suspense>
      <PageTitle title="Import leads" />
      <Suspense fallback={<p className="mt-6 text-sm text-zinc-500">Loading…</p>}>
        <ImportBody />
      </Suspense>
    </main>
  );
}

async function ImportBody() {
  await requireUser("manager", "admin");
  const [list, current] = await Promise.all([activeStates(), currentStateId()]);
  return (
    <div className="mt-6 space-y-6">
      <ImportForm states={list.map((s) => ({ id: s.id, name: s.name }))} current={current} />
      <SheetFetch />
      <RecentImports />
    </div>
  );
}

async function RecentImports() {
  const rows = await db
    .select({
      id: imports.id,
      batchNo: imports.batchNo,
      batchDate: imports.batchDate,
      fileName: imports.fileName,
      source: imports.source,
      state: states.name,
      by: users.name,
      at: imports.uploadedAt,
      total: imports.rowsTotal,
      fresh: imports.rowsNew,
      dup: imports.rowsDuplicate,
      invalid: imports.rowsInvalid,
      synced: imports.sheetSyncedAt,
      sheetRows: imports.sheetRows,
    })
    .from(imports)
    .leftJoin(users, eq(users.id, imports.uploadedBy))
    .leftJoin(states, eq(states.id, imports.stateId))
    .where(await inState(imports.stateId))
    .orderBy(desc(imports.id))
    .limit(20);

  const sync = syncConfigured();
  const pending = rows.filter((r) => !r.synced).length;
  const fmt = new Intl.DateTimeFormat("en-IN", { timeStyle: "short", timeZone: "Asia/Kolkata" });

  return (
    <section>
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-lg font-semibold">Recent imports</h2>
        {sync && pending > 1 && <SyncButton importId="all" label="Add all missing batches to the sheet" />}
      </div>
      {rows.length === 0 ? (
        <p className="mt-2 text-sm text-zinc-500">No files imported yet.</p>
      ) : (
        <div className="mt-3 overflow-x-auto border border-zinc-100 bg-white shadow-sm dark:border-zinc-800">
          <table className="w-full text-sm">
            <thead className="bg-blue-50/70 text-left text-xs uppercase tracking-wide text-blue-900/70">
              <tr>
                {["Batch no.", "Date", "Time", "State", "File", "Source", "By", "Rows", "New", "Duplicates", "Rejected", ...(sync ? ["Google Sheet"] : [])].map((h) => (
                  <th key={h} className="px-3 py-2 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap px-3 py-2 font-medium">
                    <Link href={`/leads/unassigned?tab=all&batch=${r.id}`} className="text-blue-700 hover:underline dark:text-blue-400">
                      {r.batchNo}
                    </Link>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">{r.batchDate.split("-").reverse().join("/")}</td>
                  <td className="whitespace-nowrap px-3 py-2">{fmt.format(r.at)}</td>
                  <td className="whitespace-nowrap px-3 py-2">{r.state ?? "—"}</td>
                  <td className="px-3 py-2">{r.fileName}</td>
                  <td className="px-3 py-2">{r.source ?? "—"}</td>
                  <td className="px-3 py-2">{r.by ?? "—"}</td>
                  <td className="px-3 py-2 tabular-nums">{r.total.toLocaleString("en-IN")}</td>
                  <td className="px-3 py-2 tabular-nums text-green-700">{r.fresh.toLocaleString("en-IN")}</td>
                  <td className="px-3 py-2 tabular-nums">{r.dup.toLocaleString("en-IN")}</td>
                  <td className="px-3 py-2 tabular-nums">{r.invalid.toLocaleString("en-IN")}</td>
                  {sync && (
                    <td className="px-3 py-2">
                      {r.synced ? (
                        <span className="whitespace-nowrap text-green-700">✓ {r.sheetRows}</span>
                      ) : (
                        <span className="inline-flex flex-col gap-1">
                          {r.sheetRows?.startsWith("Failed") && <span className="max-w-xs text-xs text-red-600">{r.sheetRows}</span>}
                          <SyncButton importId={r.id} />
                        </span>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
