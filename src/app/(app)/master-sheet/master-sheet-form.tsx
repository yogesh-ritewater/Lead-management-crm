import { useRef, useState, useTransition } from "react";
import { Link } from "@/router";
import { SheetSyncNote } from "@/components/sheet-sync-note";
import { importMasterSheet, previewMasterSheet, type MasterImportState, type MasterPreview } from "./actions";

const SOURCES = ["Website", "FE", "MetaAdvt", "Whatsapp", "Inbound", "Raya", "VL", "Interakt", "CP", "Employee"];

type Tab = "new" | "crm" | "bad";
const n = (v: number) => v.toLocaleString("en-IN");
const dmy = (d: string) => d.split("-").reverse().join("-");

export function MasterSheetForm() {
  const formRef = useRef<HTMLFormElement>(null);
  const [preview, setPreview] = useState<MasterPreview | null>(null);
  const [saved, setSaved] = useState<MasterImportState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("new");
  const [checking, startCheck] = useTransition();
  const [saving, startSave] = useTransition();
  const [downloading, startDownload] = useTransition();

  const reset = () => {
    setPreview(null);
    setSaved(null);
    setError(null);
  };

  const check = () =>
    startCheck(async () => {
      setSaved(null);
      setError(null);
      setPreview(await previewMasterSheet(new FormData(formRef.current!)));
      setTab("new");
    });

  const download = () =>
    startDownload(async () => {
      setError(null);
      const res = await fetch("/api/master-sheet/download", { method: "POST", body: new FormData(formRef.current!) });
      if (!res.ok) return setError((await res.text()) || "The master sheet could not be made.");
      const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "Master sheet.xlsx";
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      a.click();
      URL.revokeObjectURL(url);
    });

  const save = () =>
    startSave(async () => {
      const res = await importMasterSheet(new FormData(formRef.current!));
      setSaved(res);
      if (res.ok) setPreview(null);
    });

  const p = preview?.ok ? preview.m : null;

  return (
    <div className="space-y-6">
      <form
        ref={formRef}
        onSubmit={(e) => {
          e.preventDefault();
          check();
        }}
        className="flex flex-wrap items-end gap-4 rounded-2xl border border-zinc-100 bg-white shadow-sm p-4 dark:border-zinc-800"
      >
        <label className="block">
          <span className="text-sm font-medium">Raw export files (.xlsx or .csv, several at once)</span>
          <input
            name="files"
            type="file"
            accept=".xlsx,.csv"
            multiple
            required
            onChange={reset}
            className="mt-1 block text-sm file:mr-3 file:rounded-md file:border-0 file:bg-blue-50 file:text-blue-700 file:font-medium file:px-3 file:py-2 dark:file:bg-zinc-800"
          />
        </label>
        <label className="block">
          <span className="text-sm font-medium">Source when a file doesn&apos;t say</span>
          <select
            name="source"
            onChange={reset}
            className="mt-1 block rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900"
          >
            <option value="">— from the file name —</option>
            {SOURCES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <button
          disabled={checking}
          className="btn"
        >
          {checking ? "Reading…" : "Make master sheet"}
        </button>
      </form>

      {preview && !preview.ok && <Alert tone="red">{preview.error}</Alert>}
      {error && <Alert tone="red">{error}</Alert>}
      {saved && !saved.ok && <Alert tone="red">{saved.error}</Alert>}
      {saved?.ok && (
        <Alert tone="green">
          Batch <b>{saved.result.batchNo}</b>: saved <b>{n(saved.result.saved)}</b> new leads to Unassigned.{" "}
          {n(saved.result.duplicates)} duplicates skipped
          {saved.result.needsNumber ? `, ${n(saved.result.needsNumber)} need a valid number` : ""}.
        </Alert>
      )}

      {saved?.ok && <SheetSyncNote sheet={saved.sheet} />}

      {p && (
        <section className="space-y-4">
          <div className="overflow-x-auto border border-zinc-100 bg-white shadow-sm dark:border-zinc-800">
            <table className="w-full text-sm">
              <thead className="bg-blue-50/70 text-left text-xs uppercase tracking-wide text-blue-900/70">
                <tr>
                  {["File", "Read as", "Rows", "Leads", "Left out"].map((h) => (
                    <th key={h} className="px-3 py-2 font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {p.files.map((f) => (
                  <tr key={f.file}>
                    <td className="px-3 py-2">{f.file}</td>
                    <td className={`px-3 py-2 ${f.kind ? "" : "text-red-600"}`}>{f.label}</td>
                    <td className="px-3 py-2 tabular-nums">{n(f.total)}</td>
                    <td className="px-3 py-2 tabular-nums text-green-700">{n(f.leads)}</td>
                    <td className="px-3 py-2 text-zinc-500">
                      {[...f.skipped.map((s) => `${s.reason} ${n(s.count)}`), f.problems ? `${n(f.problems)} without a readable number (kept)` : ""]
                        .filter(Boolean)
                        .join(" · ") || "—"}
                      {f.warning && <div className="mt-1 whitespace-normal font-medium text-red-600">{f.warning}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className={`grid gap-3 ${p.unreadableCount ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3"}`}>
            <Stat label="New leads" value={p.freshCount} tone="green" />
            <Stat label="Already in CRM" value={p.inCrmCount} />
            <Stat label="Same number twice (merged)" value={p.repeated} />
            {p.unreadableCount > 0 && <Stat label="Unreadable numbers (left out)" value={p.unreadableCount} tone="red" />}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="tabs">
              <TabBtn on={tab === "new"} onClick={() => setTab("new")}>
                New leads ({n(p.freshCount)})
              </TabBtn>
              <TabBtn on={tab === "crm"} onClick={() => setTab("crm")}>
                Already in CRM ({n(p.inCrmCount)})
              </TabBtn>
              {p.unreadableCount > 0 && (
                <TabBtn on={tab === "bad"} onClick={() => setTab("bad")}>
                  Unreadable numbers ({n(p.unreadableCount)})
                </TabBtn>
              )}
            </div>
            <div className="flex gap-2">
              <button
                onClick={download}
                disabled={downloading}
                className="btn-ghost"
              >
                {downloading ? "Making file…" : "Download master sheet (.xlsx)"}
              </button>
              <button
                onClick={save}
                disabled={saving || p.freshCount === 0}
                className="btn"
              >
                {saving ? "Importing…" : `Import ${n(p.freshCount)} new leads`}
              </button>
            </div>
          </div>

          {tab === "new" && (
            <Table
              head={["Lead date", "Source", "Priority", "WA", "Name", "Mobile", "District", "Address", "Units", "Bill ₹", "Why a lead"]}
              rows={p.fresh.map((r) => [
                dmy(r.leadDate), r.leadSource || "—", r.priority, r.waStatus, r.consumerName,
                r.key ? r.mobile : <span key="m" className="text-amber-600">{r.mobile || "no number"}</span>,
                r.district, r.address, r.units, r.billAmount, <span key="note" className="text-zinc-500">{r.note}</span>,
              ])}
              more={p.freshCount - p.fresh.length}
            />
          )}
          {tab === "bad" && (
            <>
              <p className="text-sm text-red-600">
                These numbers were rounded by Excel, so they can&apos;t be called or checked against the CRM. They are not in the
                master sheet and are not imported. Download the raw file again from the platform and upload it without opening it in Excel.
              </p>
              <Table
                head={["Lead date", "Source", "Name", "Number in file", "District", "File", "Why a lead"]}
                rows={p.unreadable.map((r) => [dmy(r.leadDate), r.leadSource, r.consumerName, r.mobile, r.district, r.file, r.note])}
                more={p.unreadableCount - p.unreadable.length}
              />
            </>
          )}
          {tab === "crm" && (
            <Table
              head={["Mobile", "Name", "Source in this file", "CRM lead", "Status", "Telecaller"]}
              rows={p.inCrm.map((r) => [
                r.mobile, r.consumerName, r.leadSource,
                <Link key="l" href={`/leads/${r.leadId}`} className="text-blue-700 hover:underline dark:text-blue-400">#{r.leadId}</Link>,
                r.status, r.owner ?? "Unassigned",
              ])}
              more={p.inCrmCount - p.inCrm.length}
            />
          )}
        </section>
      )}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: "green" | "red" }) {
  const color = tone === "green" ? "text-green-700" : tone === "red" ? "text-red-600" : "";
  return (
    <div className="rounded-2xl border border-zinc-100 bg-white shadow-sm p-3 dark:border-zinc-800">
      <div className="text-xs uppercase tracking-wide text-zinc-500">{label}</div>
      <div className={`mt-1 text-2xl font-semibold tabular-nums ${color}`}>{n(value)}</div>
    </div>
  );
}

function Alert({ tone, children }: { tone: "red" | "green"; children: React.ReactNode }) {
  const cls = tone === "red" ? "border-red-200 bg-red-50 text-red-800" : "border-green-200 bg-green-50 text-green-800";
  return (
    <p role={tone === "red" ? "alert" : "status"} className={`rounded-md border px-3 py-2 text-sm ${cls}`}>
      {children}
    </p>
  );
}

function TabBtn({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`tab ${on ? "tab-on" : ""}`}
    >
      {children}
    </button>
  );
}

function Table({ head, rows, more = 0 }: { head: string[]; rows: React.ReactNode[][]; more?: number }) {
  if (!rows.length) return <p className="text-sm text-zinc-500">None.</p>;
  return (
    <div className="overflow-x-auto border border-zinc-100 bg-white shadow-sm dark:border-zinc-800">
      <table className="w-full text-sm">
        <thead className="bg-blue-50/70 text-left text-xs uppercase tracking-wide text-blue-900/70">
          <tr>
            {head.map((h) => (
              <th key={h} className="px-3 py-2 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className="whitespace-nowrap px-3 py-2">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {more > 0 && (
        <p className="border-t border-zinc-100 px-3 py-2 text-xs text-zinc-500 dark:border-zinc-800">
          …and {n(more)} more rows in the downloaded file.
        </p>
      )}
    </div>
  );
}
