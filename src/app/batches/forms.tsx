"use client";

import { useActionState, useState, useTransition } from "react";
import { Alert } from "@/components/ui";
import { recordBatch, recordReport, updateMasterContacts, type FormState } from "./actions";

const input = "mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900";
const btn = "rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50";

function Result({ state }: { state: FormState }) {
  if (!state) return null;
  return state.ok ? <Alert tone="green">{state.message}</Alert> : <Alert tone="red">{state.error}</Alert>;
}

export function BatchForm({
  districts,
  platforms,
  today,
}: {
  districts: { id: number; name: string }[];
  platforms: readonly string[];
  today: string;
}) {
  const [state, action, busy] = useActionState(recordBatch, null);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
      <label className="text-sm">
        Platform *
        <select name="platform" required defaultValue="" className={input}>
          <option value="" disabled>
            Choose…
          </option>
          {platforms.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
      </label>
      <label className="text-sm">
        District
        <select name="districtId" defaultValue="" className={input}>
          <option value="">From the file</option>
          {districts.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </label>
      <label className="text-sm">
        Sent on *
        <input name="sentOn" type="date" required defaultValue={today} max={today} className={input} />
      </label>
      <label className="text-sm lg:col-span-2">
        Batch file (.xlsx or .csv) *
        <input name="file" type="file" required accept=".xlsx,.csv" className={input} />
      </label>
      <label className="text-sm sm:col-span-2 lg:col-span-4">
        Notes
        <input name="notes" className={input} />
      </label>
      <div className="flex items-end">
        <button disabled={busy} className={`${btn} w-full`}>
          {busy ? "Saving…" : "Save batch"}
        </button>
      </div>
      <div className="sm:col-span-2 lg:col-span-5">
        <Result state={state} />
      </div>
    </form>
  );
}

export function ReportForm({ batchId, today }: { batchId: number; today: string }) {
  const [state, action, busy] = useActionState(recordReport, null);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <input type="hidden" name="batchId" value={batchId} />
      <label className="text-sm">
        Received on *
        <input name="receivedOn" type="date" required defaultValue={today} max={today} className={input} />
      </label>
      <label className="text-sm">
        Report file name
        <input name="fileName" className={input} />
      </label>
      <label className="text-sm">
        Contacts reached
        <input name="reached" type="number" min={0} className={input} />
      </label>
      <label className="text-sm">
        Leads reported
        <input name="leadsReported" type="number" min={0} className={input} />
      </label>
      <label className="text-sm sm:col-span-2 lg:col-span-3">
        Notes
        <input name="notes" className={input} />
      </label>
      <div className="flex items-end">
        <button disabled={busy} className={`${btn} w-full`}>
          {busy ? "Saving…" : "Save report"}
        </button>
      </div>
      <div className="sm:col-span-2 lg:col-span-4">
        <Result state={state} />
      </div>
    </form>
  );
}

export function MasterInput({ districtId, value }: { districtId: number; value: number | null }) {
  const [busy, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <span>
      <input
        type="number"
        min={0}
        defaultValue={value ?? ""}
        disabled={busy}
        onBlur={(e) => {
          const v = e.currentTarget.value;
          if (v === String(value ?? "")) return;
          start(async () => {
            const r = await updateMasterContacts(districtId, v);
            setErr(r.ok ? null : r.error);
          });
        }}
        className="w-28 rounded-md border border-zinc-300 px-2 py-1 text-right text-sm tabular-nums dark:border-zinc-700 dark:bg-zinc-900"
      />
      {err && <span className="ml-2 text-xs text-red-600">{err}</span>}
    </span>
  );
}
