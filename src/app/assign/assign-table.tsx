"use client";

import { useState, useTransition } from "react";
import { Alert, n, tableWrap, tbodyCls, td, th, theadCls } from "@/components/ui";
import type { PlanRow } from "@/lib/assign/service";
import {
  assignToday,
  shareTheirCallbacks,
  takeBackLeads,
  toggleLeave,
  updateTarget,
  type AssignResult,
  type OverTarget,
} from "./actions";

export function AssignTable({
  rows,
  unassigned,
  districts,
}: {
  rows: PlanRow[];
  unassigned: number;
  districts: { id: number; name: string; n: number }[];
}) {
  // District each person gets leads from; not set = all districts, dealt in turn.
  const [district, setDistrict] = useState<Record<number, number>>({});
  const suggested = () => Object.fromEntries(rows.map((r) => [r.id, r.toGive]));
  const [give, setGive] = useState<Record<number, number>>(suggested);
  // When the server sends fresh numbers (after assigning, leave, take-back…), reset the boxes but keep the message.
  const [seenRows, setSeenRows] = useState(rows);
  if (seenRows !== rows) {
    setSeenRows(rows);
    setGive(suggested());
  }
  const [over, setOver] = useState<OverTarget[] | null>(null);
  const [msg, setMsg] = useState<{ tone: "green" | "amber"; text: string } | null>(null);
  const [busy, start] = useTransition();

  const total = rows.reduce((s, r) => s + (r.onLeave ? 0 : give[r.id] || 0), 0);

  const run = (mode: "check" | "cap" | "full") =>
    start(async () => {
      const res: AssignResult = await assignToday(
        rows.map((r) => ({ userId: r.id, give: give[r.id] || 0, districtId: district[r.id] || null })),
        mode,
      );
      if (res.kind === "confirm") return setOver(res.over);
      setOver(null);
      setMsg({ tone: res.tone, text: res.message });
    });

  const act = (fn: () => Promise<unknown>, done?: (v: unknown) => string) =>
    start(async () => {
      const v = await fn();
      if (done) setMsg({ tone: "green", text: done(v) });
    });

  return (
    <div className="mt-6 space-y-4">
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <p className="text-sm text-zinc-500">
        New leads to give = daily target − callbacks in list − left from yesterday (− calls already made today). Pick a
        district to give someone leads from that district only; &quot;All districts&quot; deals a mix of the newest leads.
      </p>

      <div className={tableWrap}>
        <table className="w-full text-sm">
          <thead className={theadCls}>
            <tr>
              {[
                "Telecaller",
                "On leave",
                "Daily target",
                "Yesterday",
                "Callbacks in list",
                "Left from yesterday",
                "Already in list",
                "New leads to give",
                "District",
                "Calls made",
                "Progress",
                "",
              ].map((h) => (
                <th key={h} className={th}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className={tbodyCls}>
            {rows.map((r) => {
              const short = r.yesterday.made < r.yesterday.target;
              const pct = r.target ? Math.min(100, Math.round((r.callsMade / r.target) * 100)) : 0;
              return (
                <tr key={r.id} className={r.onLeave ? "opacity-60" : ""}>
                  <td className={`${td} font-medium`}>{r.name}</td>
                  <td className={td}>
                    <input
                      type="checkbox"
                      aria-label={`${r.name} on leave`}
                      checked={r.onLeave}
                      disabled={busy}
                      onChange={(e) => act(() => toggleLeave(r.id, e.target.checked))}
                    />
                  </td>
                  <td className={td}>
                    <input
                      type="number"
                      min={0}
                      max={1000}
                      key={r.target}
                      defaultValue={r.target}
                      aria-label={`${r.name} daily target`}
                      onBlur={(e) => {
                        const v = Number(e.target.value);
                        if (v !== r.target) act(() => updateTarget(r.id, v));
                      }}
                      className="w-20 rounded-md border border-zinc-200 bg-zinc-100 px-2 py-1 tabular-nums focus:border-blue-500 focus:bg-white focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:focus:bg-zinc-900"
                    />
                  </td>
                  <td
                    className={`${td} tabular-nums ${short ? "font-medium text-red-600" : ""}`}
                    title={`${r.yesterday.day}: ${r.yesterday.made} calls of ${r.yesterday.target}`}
                  >
                    {r.yesterday.made} / {r.yesterday.target}
                  </td>
                  <td
                    className={`${td} tabular-nums`}
                    title={`${r.overdue} carried over · ${r.dueToday} due today · ${r.confirm} to confirm`}
                  >
                    {r.callbacks}
                  </td>
                  <td className={`${td} tabular-nums`}>{r.leftFromYesterday}</td>
                  <td className={`${td} tabular-nums`}>{r.alreadyInList}</td>
                  <td className={td}>
                    <input
                      type="number"
                      min={0}
                      value={r.onLeave ? 0 : (give[r.id] ?? 0)}
                      disabled={r.onLeave}
                      aria-label={`New leads to give ${r.name}`}
                      onChange={(e) => setGive({ ...give, [r.id]: Math.max(0, Number(e.target.value)) })}
                      className="w-20 rounded-md border border-zinc-300 px-2 py-1 font-medium tabular-nums disabled:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900"
                    />
                    {r.callbacks >= r.target && !r.onLeave && (
                      <span className="ml-2 text-xs text-zinc-500">callbacks fill {r.target}</span>
                    )}
                  </td>
                  <td className={td}>
                    <select
                      value={district[r.id] ?? ""}
                      disabled={r.onLeave}
                      aria-label={`District for ${r.name}`}
                      onChange={(e) => setDistrict({ ...district, [r.id]: Number(e.target.value) })}
                      className="max-w-48 rounded-md border border-zinc-300 px-2 py-1 disabled:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900"
                    >
                      <option value="">All districts</option>
                      {districts.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} ({n(d.n)})
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className={`${td} tabular-nums`}>{r.callsMade}</td>
                  <td className={td}>
                    <div className="h-2 w-24 rounded bg-zinc-200 dark:bg-zinc-700">
                      <div className="h-2 rounded bg-green-600" style={{ width: `${pct}%` }} />
                    </div>
                  </td>
                  <td className={`${td} space-x-1`}>
                    {r.leftFromYesterday > 0 && (
                      <button
                        disabled={busy}
                        title={`Take back ${r.leftFromYesterday} uncalled new leads (back to Unassigned)`}
                        onClick={() =>
                          act(
                            () => takeBackLeads(r.id),
                            (v) => `Took back ${v} uncalled new leads from ${r.name}.`,
                          )
                        }
                        className="rounded-md border border-zinc-300 px-2 py-1 text-xs hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                      >
                        ↩ {r.leftFromYesterday}
                      </button>
                    )}
                    {r.onLeave && r.callbacks > 0 && (
                      <button
                        disabled={busy}
                        title={`Share her ${r.overdue + r.dueToday} callbacks with the others`}
                        onClick={() =>
                          act(
                            () => shareTheirCallbacks(r.id),
                            (v) => `Shared ${v} of ${r.name}'s callbacks with the others.`,
                          )
                        }
                        className="rounded-md border border-zinc-300 px-2 py-1 text-xs hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                      >
                        ⇄ {r.overdue + r.dueToday}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-end gap-3">
        {total > unassigned && (
          <span className="text-sm text-amber-700">Only {n(unassigned)} unassigned leads are available.</span>
        )}
        <button
          onClick={() => run("check")}
          disabled={busy || total === 0}
          className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {busy ? "Working…" : `Assign ${n(total)} leads`}
        </button>
      </div>

      {over && (
        <div role="dialog" aria-modal className="fixed inset-0 z-10 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-xl rounded-lg bg-white p-5 shadow-xl dark:bg-zinc-900">
            <h2 className="text-lg font-semibold">This goes over the daily target</h2>
            <div className={`mt-3 ${tableWrap}`}>
              <table className="w-full text-sm">
                <thead className={theadCls}>
                  <tr>
                    {["Telecaller", "Already in list", "Room left", "Asked", "Would have"].map((h) => (
                      <th key={h} className={th}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className={tbodyCls}>
                  {over.map((o) => (
                    <tr key={o.name}>
                      <td className={td}>{o.name}</td>
                      <td className={td}>{o.inList}</td>
                      <td className={td}>{o.room}</td>
                      <td className={td}>{o.asked}</td>
                      <td className={`${td} font-medium text-red-600`}>
                        {o.wouldHave} / {o.target}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button
                onClick={() => setOver(null)}
                className="rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700"
              >
                Cancel
              </button>
              <button
                onClick={() => run("full")}
                disabled={busy}
                className="rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700"
              >
                Give the full numbers anyway
              </button>
              <button
                onClick={() => run("cap")}
                disabled={busy}
                className="rounded-md bg-blue-600 px-3 py-2 text-sm font-medium text-white"
              >
                Give only up to the target
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
