"use client";

import { useState, useTransition } from "react";
import { fetchFromSheet, type FetchState } from "./fetch-actions";

/** Upload the downloaded "RS Maha Leads" sheet: check first (nothing saved), then bring the changes in. */
export function SheetFetch() {
  const [busy, start] = useTransition();
  const [file, setFile] = useState<File | null>(null);
  const [state, setState] = useState<FetchState | null>(null);
  const run = (apply: boolean) =>
    start(async () => {
      if (!file) return;
      const form = new FormData();
      form.set("file", file);
      form.set("apply", apply ? "1" : "0");
      setState(await fetchFromSheet(form));
    });
  const s = state?.ok ? state.summary : null;
  const todo = s ? s.changed + s.fresh : 0;

  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm">
      <h2 className="text-lg font-semibold">Calling updates from the sheet</h2>
      <p className="text-sm text-zinc-500">
        In Google Sheets open &quot;RS Maha Leads&quot; and choose File → Download → Microsoft Excel (.xlsx), then upload it here.
        What telecallers wrote (date of calling, telecaller, stage, follow-up, remarks, visit date) is brought into the CRM, and rows
        the CRM doesn&apos;t have are added. A lead with a newer call in the CRM keeps the CRM&apos;s result.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input
          type="file"
          accept=".xlsx,.csv"
          className="text-sm file:mr-3 file:rounded-md file:border-0 file:bg-zinc-100 file:px-3 file:py-1.5 file:text-sm file:font-medium"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setState(null);
          }}
        />
        <button type="button" className="btn-ghost" disabled={busy || !file} onClick={() => run(false)}>
          {busy ? "Reading the sheet…" : "Check the sheet"}
        </button>
        {state?.ok && !state.applied && todo > 0 && (
          <button type="button" className="btn" disabled={busy} onClick={() => run(true)}>
            Bring in {todo.toLocaleString("en-IN")} changes
          </button>
        )}
      </div>
      {state && !state.ok && <p className="mt-3 text-sm text-red-600">{state.error}</p>}
      {s && (
        <div className="mt-3 space-y-2 text-sm">
          {state?.ok && state.applied ? (
            <p className="font-medium text-green-700">
              Done: {state.applied.updated.toLocaleString("en-IN")} leads updated, {state.applied.added.toLocaleString("en-IN")} new leads added.
            </p>
          ) : (
            <p>
              {s.rows.toLocaleString("en-IN")} rows read · <b>{s.changed.toLocaleString("en-IN")}</b> leads changed in the sheet ·{" "}
              <b>{s.fresh.toLocaleString("en-IN")}</b> new rows · {s.keptCrm} kept the CRM&apos;s newer call
              {s.skipped ? ` · ${s.skipped} rows can't be added` : ""}.{" "}
              {todo ? "Nothing is saved until you click Bring in." : "The CRM already has everything in this file."}
            </p>
          )}
          {s.byField.length > 0 && <p className="text-xs text-zinc-500">{s.byField.map(([k, v]) => `${k} ${v}`).join(" · ")}</p>}
          {s.sample.length > 0 && (
            <div className="max-h-80 overflow-auto rounded-md border border-zinc-200">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-zinc-50 text-left text-zinc-500">
                  <tr>
                    <th className="px-2 py-1">Row</th>
                    <th className="px-2 py-1">Lead</th>
                    <th className="px-2 py-1">Mobile</th>
                    <th className="px-2 py-1">What</th>
                  </tr>
                </thead>
                <tbody>
                  {s.sample.map((x) => (
                    <tr key={`${x.row}-${x.what}`} className="border-t border-zinc-100">
                      <td className="px-2 py-1">{x.row}</td>
                      <td className="px-2 py-1">
                        {x.leadId ? <a className="text-blue-700 hover:underline" href={`/leads/${x.leadId}`}>#{x.leadId}</a> : "new"}
                      </td>
                      <td className="px-2 py-1">{x.mobile}</td>
                      <td className="px-2 py-1">{x.what}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
