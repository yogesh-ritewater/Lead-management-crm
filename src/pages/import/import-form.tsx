import { useRef, useState, useTransition } from "react";
import { SheetSyncNote } from "@/components/sheet-sync-note";
import { previewImport, saveImport, type CommitState, type PreviewState } from "./actions";

type Tab = "new" | "dup" | "invalid";

/** states: the active states; stateSel: the chosen one's id, or "all" (each row's State column decides). */
export function ImportForm({ states, stateSel, onState }: { states: { id: number; name: string }[]; stateSel: string; onState: (v: string) => void }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [saved, setSaved] = useState<CommitState | null>(null);
  const [tab, setTab] = useState<Tab>("new");
  const [checking, startCheck] = useTransition();
  const [saving, startSave] = useTransition();
  const stateName = (id: string | number) => states.find((s) => String(s.id) === String(id))?.name;

  const reset = () => {
    setPreview(null);
    setSaved(null);
  };

  const check = () =>
    startCheck(async () => {
      setSaved(null);
      const res = await previewImport(new FormData(formRef.current!));
      setPreview(res);
      setTab("new");
    });

  const save = () =>
    startSave(async () => {
      const res = await saveImport(new FormData(formRef.current!));
      setSaved(res);
      if (res.ok) {
        setPreview(null);
        formRef.current!.reset();
      }
    });

  const p = preview?.ok ? preview.preview : null;
  const crmDupes = p?.duplicates.filter((d) => d.where === "crm").length ?? 0;
  const fileDupes = p?.duplicates.filter((d) => d.where === "file").length ?? 0;
  const reopen = p?.duplicates.filter((d) => d.willReopen).length ?? 0;
  const kept = p?.invalid.filter((x) => x.kept).length ?? 0;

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
          <span className="text-sm font-medium">State</span>
          <select
            name="state"
            required
            value={stateSel}
            onChange={(e) => {
              onState(e.target.value);
              reset();
            }}
            className="mt-1 block rounded-md border border-zinc-300 px-2 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900"
          >
            <option value="all">All states</option>
            {states.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-sm font-medium">Lead file (.xlsx or .csv)</span>
          <input
            name="file"
            type="file"
            accept=".xlsx,.csv"
            required
            onChange={reset}
            className="mt-1 block text-sm file:mr-3 file:rounded-md file:border-0 file:bg-blue-50 file:text-blue-700 file:font-medium file:px-3 file:py-2 dark:file:bg-zinc-800"
          />
        </label>
        <button
          disabled={checking}
          className="btn"
        >
          {checking ? "Checking…" : "Check file"}
        </button>
        <a href="/api/import/template" download className="btn-ghost ml-auto">
          Download template
        </a>
      </form>

      {preview && !preview.ok && <Alert tone="red">{preview.error}</Alert>}
      {saved && !saved.ok && <Alert tone="red">{saved.error}</Alert>}
      {saved?.ok && (
        <Alert tone="green">
          Batch <b>{saved.result.batchNo}</b>: saved <b>{saved.result.saved.toLocaleString("en-IN")}</b> new leads to
          Unassigned.{" "}
          {saved.result.duplicates.toLocaleString("en-IN")} duplicates skipped
          {saved.result.reopened ? `, ${saved.result.reopened} closed leads reopened` : ""},{" "}
          {saved.result.needsNumber
            ? `${saved.result.needsNumber.toLocaleString("en-IN")} of them need a valid number (Unassigned → Needs a number), `
            : ""}
          {saved.result.invalid.toLocaleString("en-IN")} company numbers rejected.
        </Alert>
      )}

      {saved?.ok && <SheetSyncNote sheet={saved.sheet} />}

      {p && (
        <section className="space-y-4">
          <div>
            <h2 className="text-lg font-semibold">{p.fileName}</h2>
            <p className="text-sm text-zinc-500">
              {p.kind === "missed" ? "Missed-caller list" : "Daily lead file"} for{" "}
              <b>{stateSel === "all" ? "all states" : stateName(stateSel)}</b> · {p.totalRows.toLocaleString("en-IN")}{" "}
              rows. Nothing is saved until you click Save.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="New" value={p.freshCount} tone="green" />
            <Stat label="Already in CRM" value={crmDupes} />
            <Stat label="Repeated in file" value={fileDupes} />
            <Stat label="Number needs fixing" value={kept} tone={kept ? "amber" : undefined} />
          </div>

          {reopen > 0 && (
            <Alert tone="amber">
              {reopen} existing leads were closed as Unreachable or Not interested. Saving reopens them to Unassigned.
            </Alert>
          )}
          {p.unknownDistricts.length > 0 && (
            <Alert tone="amber">
              <b>Districts not recognised</b> (saved without a district and kept for admin review):{" "}
              {p.unknownDistricts
                .slice(0, 15)
                .map((d) => `${d.spelling} (${d.count})`)
                .join(", ")}
              {p.unknownDistricts.length > 15 ? ` and ${p.unknownDistricts.length - 15} more` : ""}
            </Alert>
          )}

          <div className="flex items-center justify-between gap-4">
            <div className="tabs">
              <TabBtn on={tab === "new"} onClick={() => setTab("new")}>
                New ({p.freshCount})
              </TabBtn>
              <TabBtn on={tab === "dup"} onClick={() => setTab("dup")}>
                Duplicates ({p.duplicates.length})
              </TabBtn>
              <TabBtn on={tab === "invalid"} onClick={() => setTab("invalid")}>
                Number problems ({p.invalid.length})
              </TabBtn>
            </div>
            <button
              onClick={save}
              disabled={saving || p.freshCount + reopen === 0}
              className="btn"
            >
              {saving ? "Saving…" : `Save ${p.freshCount.toLocaleString("en-IN")} new leads`}
            </button>
          </div>

          {tab === "new" && (
            <Table
              head={["Row", "Mobile", "Name", "State", "District", "Source", "Lead date", "Units", "Bill ₹"]}
              rows={p.fresh.map((r) => [
                r.rowNumber,
                r.mobile ?? <span className="text-amber-600">needs a number</span>,
                r.consumerName ?? r.firstName,
                stateName(r.stateId) ?? "—",
                r.districtName ?? (r.districtRaw ? <span className="text-amber-600">{r.districtRaw} ?</span> : "—"),
                r.leadSource ?? "—",
                r.leadDate.split("-").reverse().join("-"),
                r.units ?? "",
                r.billAmount ?? "",
              ])}
              more={p.freshCount - p.fresh.length}
            />
          )}
          {tab === "dup" && (
            <Table
              head={["Row", "Mobile", "Name", "Where", "Owner", "Status", "On save"]}
              rows={p.duplicates.map((d) => [
                d.rowNumber,
                d.mobile,
                d.name,
                d.where === "crm" ? `Lead #${d.leadId}` : "Earlier row in this file",
                d.where === "crm" ? (d.owner ?? "Unassigned") : "",
                d.status ?? "",
                d.where === "file" ? "Skipped" : d.willReopen ? "Reopened" : "Note added",
              ])}
            />
          )}
          {tab === "invalid" && (
            <Table
              head={["Row", "Mobile in file", "Name", "Problem", "On save"]}
              rows={p.invalid.map((r) => [
                r.rowNumber,
                r.mobile || "—",
                r.name,
                r.reason,
                r.kept ? "Saved: needs a valid number" : "Not saved",
              ])}
            />
          )}
        </section>
      )}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: "green" | "red" | "amber" }) {
  const color = tone === "green" ? "text-green-700" : tone === "red" ? "text-red-600" : tone === "amber" ? "text-amber-600" : "";
  return (
    <div className="rounded-2xl border border-zinc-100 bg-white shadow-sm p-3 dark:border-zinc-800">
      <div className="text-xs uppercase tracking-wide text-zinc-500">{label}</div>
      <div className={`mt-1 text-2xl font-semibold tabular-nums ${color}`}>{value.toLocaleString("en-IN")}</div>
    </div>
  );
}

function Alert({ tone, children }: { tone: "red" | "green" | "amber"; children: React.ReactNode }) {
  const cls = {
    red: "border-red-200 bg-red-50 text-red-800",
    green: "border-green-200 bg-green-50 text-green-800",
    amber: "border-amber-200 bg-amber-50 text-amber-900",
  }[tone];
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
          …and {more.toLocaleString("en-IN")} more rows not shown.
        </p>
      )}
    </div>
  );
}
