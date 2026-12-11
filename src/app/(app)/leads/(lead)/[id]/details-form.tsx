"use client";

import { useState, useTransition } from "react";
import { Alert } from "@/components/ui";
import { updateDetailsAction, type SaveState } from "./actions";

const input =
  "mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900";

export type DetailsValues = {
  name: string;
  stateId: number;
  districtId: number | null;
  address: string;
  segment: string;
  units: string;
  bill: string;
  consumerNo: string;
};

/**
 * "Update customer details": what the telecaller learns on the call when the sheet left something out
 * (name, state, district, address…). Opens by itself when the name or district is missing.
 */
export function DetailsForm(props: {
  leadId: number;
  values: DetailsValues;
  missing: string[];
  states: { id: number; name: string }[];
  districts: { id: number; name: string; stateId: number }[];
  segments: string[];
}) {
  const [state, setState] = useState<SaveState | null>(null);
  const [busy, start] = useTransition();
  const [open, setOpen] = useState(props.missing.length > 0);
  const [stateId, setStateId] = useState(props.values.stateId);
  const [districtId, setDistrictId] = useState<string>(props.values.districtId ? String(props.values.districtId) : "");
  const districts = props.districts.filter((d) => d.stateId === stateId);
  const v = props.values;

  if (!open)
    return (
      <button onClick={() => setOpen(true)} className="btn-ghost w-full text-sm">
        ✎ Update customer details
      </button>
    );

  return (
    <form
      action={(f) =>
        start(async () => {
          const g = (k: string) => String(f.get(k) ?? "");
          setState(
            await updateDetailsAction({
              leadId: props.leadId,
              name: g("name"),
              stateId,
              districtId: districtId ? Number(districtId) : null,
              address: g("address"),
              segment: g("segment"),
              units: g("units"),
              bill: g("bill"),
              consumerNo: g("consumerNo"),
            }),
          );
        })
      }
      className="space-y-3 rounded-2xl border border-zinc-100 bg-white p-4 text-sm shadow-sm dark:border-zinc-800"
    >
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Update customer details</h2>
        <button type="button" onClick={() => setOpen(false)} className="text-xs text-zinc-500 underline">
          Close
        </button>
      </div>
      {props.missing.length > 0 && (
        <p className="text-xs text-amber-700 dark:text-amber-400">Missing: {props.missing.join(", ")}. Ask the customer on the call.</p>
      )}
      <label className="block font-medium">
        Customer name
        <input name="name" defaultValue={v.name} placeholder="Full name" className={input} />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="block font-medium">
          State
          <select
            value={stateId}
            onChange={(e) => {
              setStateId(Number(e.target.value));
              setDistrictId("");
            }}
            className={input}
          >
            {props.states.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block font-medium">
          District
          <select value={districtId} onChange={(e) => setDistrictId(e.target.value)} className={input}>
            <option value="">— Not known —</option>
            {districts.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="block font-medium">
        Address
        <textarea name="address" defaultValue={v.address} rows={2} placeholder="Village / taluka / city" className={input} />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="block font-medium">
          Segment
          <select name="segment" defaultValue={v.segment} className={input}>
            <option value="">—</option>
            {[...new Set([...props.segments, ...(v.segment ? [v.segment] : [])])].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label className="block font-medium">
          Consumer no.
          <input name="consumerNo" defaultValue={v.consumerNo} className={input} />
        </label>
        <label className="block font-medium">
          Units
          <input name="units" inputMode="decimal" defaultValue={v.units} className={input} />
        </label>
        <label className="block font-medium">
          Bill (₹)
          <input name="bill" inputMode="decimal" defaultValue={v.bill} className={input} />
        </label>
      </div>
      <button disabled={busy} className="btn w-full">
        {busy ? "Saving…" : "Save details"}
      </button>
      {state && !state.ok && <Alert tone="red">{state.error}</Alert>}
      {state?.ok && <Alert tone="green">{state.message}</Alert>}
    </form>
  );
}
