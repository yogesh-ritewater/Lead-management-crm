import { Link, useServerData } from "@/router";
import { ImportGap } from "./import-dupes";
import { Suspense } from "react";
import { PageTitle } from "@/components/ui";
import { ImportForm } from "./import-form";
import { SyncButton } from "./sync-button";
import { PageSkeleton } from "@/components/page-skeleton";
import { loadImportPage, loadRecentImports } from "./data";

const TITLE = "Import leads · Rite Solar Lead CRM";

export default function ImportPage() {
  return (
    <main className="mx-auto w-full max-w-6xl px-6 pb-6">
      <title>{TITLE}</title>
      <PageTitle title="Import leads" />
      <Suspense fallback={<PageSkeleton />}>
        <ImportBody />
      </Suspense>
    </main>
  );
}

function ImportBody() {
  const { states, current } = useServerData(loadImportPage);
  return (
    <div className="mt-6 space-y-6">
      <ImportForm states={states} current={current} />
      {/* "Calling updates from the sheet" is gone: from 15 Dec calls are logged in the app, and loading the sheet
          again would count its calls twice. (sheet-fetch.tsx is kept, unused.) */}
      <RecentImports />
    </div>
  );
}

function RecentImports() {
  const { rows, sync } = useServerData(loadRecentImports);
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
        // Compact: one line per row, small text, columns as wide as their content, the box as wide as the table.
        <div className="mt-3 w-fit max-w-full overflow-x-auto border border-zinc-100 bg-white shadow-sm dark:border-zinc-800">
          <table className="w-auto text-xs">
            <thead className="bg-blue-50/70 text-left text-[11px] uppercase tracking-wide text-blue-900/70">
              <tr>
                {["Batch no.", "Date", "State", "File", "Source", "By", "Rows", "New", "Why not new", ...(sync ? ["Google Sheet"] : [])].map((h) => (
                  <th key={h} className="whitespace-nowrap px-2 py-1.5 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 whitespace-nowrap dark:divide-zinc-800">
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-blue-50/40">
                  <td className="px-2 py-1 font-medium">
                    <Link href={`/leads/unassigned?tab=all&batch=${r.id}`} className="text-blue-700 hover:underline dark:text-blue-400">
                      {r.batchNo}
                    </Link>
                  </td>
                  <td className="px-2 py-1 tabular-nums">
                    {r.batchDate.split("-").reverse().join("/")} <span className="text-zinc-500">{fmt.format(r.at)}</span>
                  </td>
                  <td className="px-2 py-1">{r.state ?? "—"}</td>
                  <td className="max-w-56 truncate px-2 py-1" title={r.fileName}>
                    {r.fileName}
                  </td>
                  <td className="px-2 py-1">{r.source ?? "—"}</td>
                  <td className="px-2 py-1">{r.by ?? "—"}</td>
                  <td className="px-2 py-1 text-right tabular-nums">{r.total.toLocaleString("en-IN")}</td>
                  <td className="px-2 py-1 text-right tabular-nums text-green-700">{r.fresh.toLocaleString("en-IN")}</td>
                  <td className="px-2 py-1">
                    <ImportGap r={r} />
                  </td>
                  {sync && (
                    <td className="px-2 py-1">
                      {r.synced ? (
                        <span className="text-green-700">✓ {r.sheetRows}</span>
                      ) : (
                        <span className="inline-flex flex-col gap-1">
                          {r.sheetRows?.startsWith("Failed") && <span className="max-w-xs whitespace-normal text-red-600">{r.sheetRows}</span>}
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
