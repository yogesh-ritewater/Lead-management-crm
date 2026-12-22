import { Link, useServerData } from "@/router";
import { ImportGap } from "./import-dupes";
import { PageTitle, tableWrap, tbodyCls, td, th, theadCls } from "@/components/ui";
import { ImportForm } from "./import-form";
import { SyncButton } from "./sync-button";
import { loadImportPage, loadRecentImports } from "./data";

const TITLE = "Import leads · Rite Solar Lead CRM";

export default function ImportPage() {
  return (
    <main className="mx-auto w-full max-w-7xl px-6 pb-6">
      <title>{TITLE}</title>
      <PageTitle title="Import leads" />
      <>
        <ImportBody />
      </>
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
        <div className={`${tableWrap} mt-3`}>
          <table className="w-full text-sm">
            <thead className={theadCls}>
              <tr>
                {["Batch no.", "Date", "State", "File", "Source", "By", "Rows", "New", "Why not new", ...(sync ? ["Google Sheet"] : [])].map((h) => (
                  <th key={h} className={`${th} ${h === "Rows" || h === "New" ? "text-right" : ""}`}>
                    {h === "File" ? <span className="inline-block min-w-24">{h}</span> : h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className={tbodyCls}>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className={td}>
                    <Link href={`/leads/unassigned?tab=all&batch=${r.id}`} className="text-blue-700 hover:underline dark:text-blue-400">
                      {r.batchNo}
                    </Link>
                  </td>
                  <td className={`${td} tabular-nums`}>
                    {r.batchDate.split("-").reverse().join("/")} <span className="text-zinc-500">{fmt.format(r.at)}</span>
                  </td>
                  <td className={td}>{r.state ?? "—"}</td>
                  {/* w-full + max-w-0: the file name gets the width the other columns leave, cut with "…". */}
                  <td className={`${td} w-full max-w-0 truncate`} title={r.fileName}>
                    {r.fileName}
                  </td>
                  <td className={td}>{r.source ?? "—"}</td>
                  <td className={td}>{r.by ?? "—"}</td>
                  <td className={`${td} text-right tabular-nums`}>{r.total.toLocaleString("en-IN")}</td>
                  <td className={`${td} text-right tabular-nums text-green-700`}>{r.fresh.toLocaleString("en-IN")}</td>
                  <td className={td}>
                    <ImportGap r={r} />
                  </td>
                  {sync && (
                    <td className={td}>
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
