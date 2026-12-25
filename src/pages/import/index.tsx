import { useDeferredValue, useState } from "react";
import { Link, useRouter, useServerData } from "@/router";
import { chooseState } from "@/components/state-actions";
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
  // The page's own state: starts as the one in the top bar. The list below follows it.
  const [sel, setSel] = useState(current ? String(current) : "all");
  const shown = useDeferredValue(sel); // the old list stays on screen until the new one is here
  return (
    <div className="mt-6 space-y-6">
      <ImportForm states={states} stateSel={sel} onState={setSel} />
      {/* "Calling updates from the sheet" is gone: from 15 Dec calls are logged in the app, and loading the sheet
          again would count its calls twice. (sheet-fetch.tsx is kept, unused.) */}
      <RecentImports state={Number(shown) || null} stateName={states.find((s) => String(s.id) === shown)?.name} topBar={current} onAll={() => setSel("all")} />
    </div>
  );
}

function RecentImports({ state, stateName, topBar, onAll }: { state: number | null; stateName?: string; topBar: number | null; onAll: () => void }) {
  const router = useRouter();
  const { rows, sync } = useServerData(loadRecentImports, state);
  const pending = rows.filter((r) => !r.synced).length;
  const fmt = new Intl.DateTimeFormat("en-IN", { timeStyle: "short", timeZone: "Asia/Kolkata" });

  return (
    <section>
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-lg font-semibold">Recent imports</h2>
        {sync && pending > 1 && <SyncButton importId="all" label="Add all missing batches to the sheet" />}
      </div>
      {rows.length === 0 ? (
        <p className="mt-2 text-sm text-zinc-500">
          No files imported{stateName ? ` for ${stateName}` : ""} yet.
          {state && (
            <button type="button" onClick={onAll} className="ml-2 text-blue-700 hover:underline">
              Show all states
            </button>
          )}
        </p>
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
                    <Link
                      href={`/leads/unassigned?tab=all&batch=${r.id}`}
                      onClick={async (e) => {
                        // Another state's file: the Leads page would hide its leads, so the top bar goes to All states.
                        if (!topBar || r.stateId === topBar || e.ctrlKey || e.metaKey) return;
                        e.preventDefault();
                        await chooseState("all");
                        router.push(`/leads/unassigned?tab=all&batch=${r.id}`);
                        router.refresh();
                      }}
                      className="text-blue-700 hover:underline dark:text-blue-400">
                      {r.batchNo}
                    </Link>
                  </td>
                  <td className={`${td} tabular-nums`}>
                    {r.batchDate.split("-").reverse().join("/")} <span className="text-zinc-500">{fmt.format(r.at)}</span>
                  </td>
                  <td className={td}>{r.state ?? "All states"}</td>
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
