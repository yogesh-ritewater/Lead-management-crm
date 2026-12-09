"use client";

import { useState } from "react";

type Range = { from: string | null; to: string | null };

/**
 * "Lead date / Last called" with From and To. With no dates chosen, From and To show the whole range her leads
 * cover, so she can see it and narrow it. Switching the date type swaps in that type's range, unless she has
 * already typed her own dates.
 */
export function DateFields({
  by,
  from,
  to,
  ranges,
  today,
}: {
  by: "lead" | "called";
  from: string | null;
  to: string | null;
  ranges: { lead: Range; called: Range };
  today: string;
}) {
  const cap = (d: string | null) => (d && d > today ? today : d);
  const auto = (b: "lead" | "called") => ({ from: ranges[b].from ?? "", to: cap(ranges[b].to) ?? "" });
  const [kind, setKind] = useState(by);
  const [f, setF] = useState(from ?? auto(by).from);
  const [t, setT] = useState(to ?? auto(by).to);

  const change = (b: "lead" | "called") => {
    const was = auto(kind);
    // Still showing the automatic range: follow the new type. Her own dates: keep them.
    if (f === was.from && t === was.to) {
      setF(auto(b).from);
      setT(auto(b).to);
    }
    setKind(b);
  };

  return (
    <>
      <select name="by" value={kind} onChange={(e) => change(e.target.value as "lead" | "called")} aria-label="Which date" className="field">
        <option value="lead">Lead date</option>
        <option value="called">Last called</option>
      </select>
      <label className="flex items-center gap-1.5 text-sm text-zinc-500">
        From
        <input type="date" name="from" value={f} onChange={(e) => setF(e.target.value)} max={today} className="field py-1.5" />
      </label>
      <label className="flex items-center gap-1.5 text-sm text-zinc-500">
        To
        <input type="date" name="to" value={t} onChange={(e) => setT(e.target.value)} max={today} className="field py-1.5" />
      </label>
    </>
  );
}
