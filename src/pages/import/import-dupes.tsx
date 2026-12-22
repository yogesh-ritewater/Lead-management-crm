// Recent imports: why "Rows" and "New" differ, and the batch's numbers that were already in the CRM (popup).
import { Link, useServerData } from "@/router";
import { Suspense, useEffect, useState } from "react";
import { loadImportDuplicates } from "./data";

type Row = { id: number; total: number; fresh: number; dup: number; invalid: number; inCrm: number };

/** The short reason under "Rows / New", e.g. "6 already in CRM · 1 twice in file". Clicking opens the list. */
export function ImportGap({ r }: { r: Row }) {
  const [open, setOpen] = useState(false);
  const inFile = Math.max(0, r.dup - r.inCrm);
  const parts = [
    r.inCrm > 0 && `${r.inCrm.toLocaleString("en-IN")} already in CRM`,
    inFile > 0 && `${inFile.toLocaleString("en-IN")} twice in file`,
    r.invalid > 0 && `${r.invalid.toLocaleString("en-IN")} rejected`,
  ].filter(Boolean);
  if (!parts.length) return <span className="text-zinc-400">—</span>;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="text-left text-amber-800 hover:underline" title="See which leads">
        {/* Two reasons go on two lines, so the table fits the screen. */}
        {parts.map((p) => (
          <span key={String(p)} className="block whitespace-nowrap">
            {p}
          </span>
        ))}
      </button>
      {open && <DupesDialog importId={r.id} onClose={() => setOpen(false)} />}
    </>
  );
}

function DupesDialog({ importId, onClose }: { importId: number; onClose: () => void }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div role="dialog" aria-modal className="fixed inset-0 z-30 flex items-center justify-center bg-black/40 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="flex max-h-[85vh] w-full max-w-4xl flex-col rounded-xl bg-white shadow-xl">
        <Suspense fallback={<p className="p-6 text-sm text-zinc-500">Loading…</p>}>
          <Body importId={importId} onClose={onClose} />
        </Suspense>
      </div>
    </div>
  );
}

const n = (v: number) => v.toLocaleString("en-IN");
const dmy = (d: string | null) => (d ? d.split("-").reverse().join("-") : "—");

function Body({ importId, onClose }: { importId: number; onClose: () => void }) {
  const d = useServerData(loadImportDuplicates, importId);
  if (!d) return <p className="p-6 text-sm">This batch no longer exists.</p>;
  return (
    <>
      <div className="border-b border-zinc-200 p-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold">{d.batchNo}: why not every row is new</h2>
            <p className="text-sm text-zinc-500">{d.fileName}</p>
          </div>
          <button type="button" onClick={onClose} className="btn-ghost btn-sm">
            Close
          </button>
        </div>
        {/* The sum, so the numbers can be checked at a glance. */}
        <p className="mt-3 rounded-lg bg-zinc-50 px-3 py-2 text-sm tabular-nums">
          <b>{n(d.total)}</b> rows = <span className="text-green-700">{n(d.fresh)} new</span>
          {" + "}
          <span className="text-amber-800">{n(d.list.length)} already in the CRM</span>
          {d.inFile > 0 && <> + {n(d.inFile)} same number twice in the file</>}
          {d.invalid > 0 && <> + {n(d.invalid)} rejected (company number or no usable number)</>}
        </p>
        {d.inFile > 0 && (
          <p className="mt-1 text-xs text-zinc-500">A number repeated inside the file is saved once; the repeat rows are not kept, so they can't be listed.</p>
        )}
      </div>
      <div className="overflow-auto">
        {d.list.length === 0 ? (
          <p className="p-6 text-sm text-zinc-500">No number in this file was already in the CRM.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white text-left text-[11px] uppercase tracking-wide text-zinc-600 shadow-[0_1px_0_#e4e4e7]">
              <tr>
                {["Lead", "Name", "Mobile", "In CRM since", "Lead date", "Source", "Status now", "Telecaller"].map((h) => (
                  <th key={h} className="whitespace-nowrap px-3 py-2 font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {d.list.map((x) => (
                <tr key={x.leadId} className="hover:bg-blue-50/40">
                  <td className="whitespace-nowrap px-3 py-1.5">
                    <Link href={`/leads/${x.leadId}`} className="text-blue-700 hover:underline">
                      {x.code ?? x.leadId}
                    </Link>
                  </td>
                  <td className="px-3 py-1.5">{x.name ?? "—"}</td>
                  <td className="whitespace-nowrap px-3 py-1.5 tabular-nums">{x.mobile}</td>
                  <td className="whitespace-nowrap px-3 py-1.5">{x.added}</td>
                  <td className="whitespace-nowrap px-3 py-1.5">{dmy(x.leadDate)}</td>
                  <td className="whitespace-nowrap px-3 py-1.5">{x.source ?? "—"}</td>
                  <td className="whitespace-nowrap px-3 py-1.5">
                    {x.status}
                    {x.reopened && (
                      <span className="ml-1 rounded-full bg-sky-100 px-1.5 text-[11px] text-sky-800" title="It was closed (unreachable / not interested) and this file opened it again">
                        reopened
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-1.5">{x.owner ?? <span className="text-zinc-400">Unassigned</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
