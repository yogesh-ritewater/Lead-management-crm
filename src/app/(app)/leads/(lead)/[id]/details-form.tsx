"use client";

import { useState, useTransition } from "react";
import { Alert } from "@/components/ui";
import { updateDetailsAction, type SaveState } from "./actions";

const input =
  "mt-1 w-full border border-zinc-300 bg-white px-2 py-1 text-sm font-normal dark:border-zinc-700 dark:bg-zinc-900";

// Fields that get a wider column within their section.
const WIDE = ["Address", "District", "Name"];

// Which section each field goes in (user's reference design, 11 Dec 2026).
const SECTIONS = [
  { title: "Contact details", fields: ["Name", "Mobile", "In the file", "Other numbers", "Owner", "Same number as"] },
  { title: "Call information", fields: ["Next call", "Attempts"] },
  { title: "Outcome", fields: ["Last outcome"] },
  { title: "Location", fields: ["Google Sheet", "District", "Address"] },
  { title: "Lead information", fields: ["Units / Bill", "Source", "Lead date", "Segment", "Sheet remarks"] },
];
// Which sections share a row on a wide screen (they stack on smaller ones).
const ROWS = [["Contact details", "Call information", "Outcome"], ["Location"], ["Lead information"]];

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
 * The lead's details card. "✎ Edit" turns the customer fields (name, state, district, address, units, bill and
 * segment) into inputs in place, for what the telecaller learns on the call. The other rows stay
 * as they are. Opens in edit mode by itself when the name or district is missing.
 */
export function FactsCard(props: {
  leadId: number;
  rows: [string, React.ReactNode][];
  values: DetailsValues;
  missing: string[];
  states: { id: number; name: string }[];
  districts: { id: number; name: string; stateId: number }[];
  segments: string[];
}) {
  const v = props.values;
  const [editing, setEditing] = useState(props.missing.length > 0);
  const [state, setState] = useState<SaveState | null>(null);
  const [busy, start] = useTransition();
  const [stateId, setStateId] = useState(v.stateId);
  const [districtId, setDistrictId] = useState(v.districtId ? String(v.districtId) : "");
  const districts = props.districts.filter((d) => d.stateId === stateId);

  const cancel = () => {
    setEditing(false);
    setState(null);
    setStateId(v.stateId);
    setDistrictId(v.districtId ? String(v.districtId) : "");
  };

  // In edit mode these rows become inputs; Name and Consumer no. are added if the card doesn't show them.
  const field: Record<string, React.ReactNode> = {
    Name: <input name="name" defaultValue={v.name} placeholder="Customer name" className={input} />,
    District: (
      <div className="grid grid-cols-2 gap-2">
        <select
          aria-label="State"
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
        <select aria-label="District" value={districtId} onChange={(e) => setDistrictId(e.target.value)} className={input}>
          <option value="">— District —</option>
          {districts.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </div>
    ),
    Address: <textarea name="address" defaultValue={v.address} rows={2} placeholder="Village / taluka / city" className={input} />,
    "Units / Bill": (
      <div className="grid grid-cols-2 gap-2">
        <input name="units" inputMode="decimal" defaultValue={v.units} placeholder="Units" aria-label="Units" className={input} />
        <input name="bill" inputMode="decimal" defaultValue={v.bill} placeholder="Bill ₹" aria-label="Bill" className={input} />
      </div>
    ),
    Segment: (
      <select name="segment" defaultValue={v.segment} className={input}>
        <option value="">—</option>
        {[...new Set([...props.segments, ...(v.segment ? [v.segment] : [])])].map((s) => (
          <option key={s}>{s}</option>
        ))}
      </select>
    ),
  };
  // Name is one of the card's rows (Contact details), so it is shown and edited in the same place.
  const rows = props.rows;
  const byLabel = new Map(rows);
  // The card's sections, as in the user's reference: fields not shown to this viewer simply drop out,
  // and a section with nothing left is not drawn.
  const sections = SECTIONS.map((s) => ({ ...s, fields: s.fields.filter((k) => byLabel.has(k)) })).filter((s) => s.fields.length);
  // Sections are laid out in rows so the whole card fits on screen: Contact, Call information and Outcome
  // share the first row (each as wide as its number of fields); Location and Lead information get a row each.
  const lines = ROWS.map((titles) => sections.filter((s) => titles.includes(s.title))).filter((r) => r.length);

  // A plain function, not a component: a component made here would be new on every render and wipe typed text.
  const section = ({ title, fields }: { title: string; fields: string[] }) => (
    <section
      key={title}
      style={{ flexGrow: fields.reduce((n, k) => n + (WIDE.includes(k) ? 1.6 : 1), 0) }}
      className="min-w-0 overflow-hidden lg:basis-0 rounded-lg border border-blue-100 dark:border-blue-950"
    >
      <h3 className="bg-blue-50 px-3 py-1 text-xs font-semibold text-zinc-900 dark:bg-blue-950/40 dark:text-zinc-100">{title}</h3>
      <dl className="flex flex-col divide-y divide-zinc-100 sm:flex-row sm:divide-x sm:divide-y-0 dark:divide-zinc-800">
        {fields.map((k) => {
          const edit = editing && field[k];
          return (
            <div key={k} className={`min-w-0 px-3 py-1.5 ${WIDE.includes(k) ? "sm:flex-[1.6]" : "sm:flex-1"} ${edit ? "bg-blue-50/30 dark:bg-blue-950/10" : ""}`}>
              <dt className="text-[11px] text-zinc-500">{k}</dt>
              <dd className="break-words font-medium leading-snug text-zinc-900 dark:text-zinc-100">{edit ? field[k] : (byLabel.get(k) ?? "—")}</dd>
            </div>
          );
        })}
      </dl>
    </section>
  );

  return (
    <form
      action={(f) =>
        start(async () => {
          const g = (k: string) => String(f.get(k) ?? "");
          const res = await updateDetailsAction({
            leadId: props.leadId,
            name: g("name"),
            stateId,
            districtId: districtId ? Number(districtId) : null,
            address: g("address"),
            segment: g("segment"),
            units: g("units"),
            bill: g("bill"),
            // Not on the card any more: sent back unchanged so saving never clears it.
            consumerNo: v.consumerNo,
          });
          setState(res);
          if (res.ok) setEditing(false);
        })
      }
      className="rounded-2xl border border-zinc-100 bg-white p-3 text-sm shadow-sm dark:border-zinc-800"
    >
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">Lead details</h2>
        {!editing && (
          <button type="button" onClick={() => { setState(null); setEditing(true); }} className="text-sm font-medium text-blue-600 hover:underline">
            Edit
          </button>
        )}
      </div>
      {editing && props.missing.length > 0 && (
        <p className="mb-2 text-xs text-amber-700 dark:text-amber-400">Missing: {props.missing.join(", ")}. Ask the customer on the call.</p>
      )}
      <div className="space-y-2">
        {lines.map((line) => (
          <div key={line.map((s) => s.title).join("+")} className="flex flex-col gap-2 lg:flex-row">
            {line.map((s) => section(s))}
          </div>
        ))}
      </div>
      {editing && (
        <div className="mt-3 flex items-center gap-2">
          <button disabled={busy} className="btn">
            {busy ? "Saving…" : "Save details"}
          </button>
          <button type="button" onClick={cancel} className="btn-ghost">
            Cancel
          </button>
        </div>
      )}
      {state && !state.ok && <div className="mt-3"><Alert tone="red">{state.error}</Alert></div>}
      {state?.ok && !editing && <div className="mt-3"><Alert tone="green">{state.message}</Alert></div>}
    </form>
  );
}
