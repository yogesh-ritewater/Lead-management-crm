"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { Alert, n, tableWrap, tbodyCls, td, th, theadCls } from "@/components/ui";
import { planErrors, rangeLabel, readCount, type Availability, type DateRange } from "@/lib/assign/rules";
import type { NowCalling, PlanRow } from "@/lib/assign/service";
import { formatDay } from "@/lib/day";
import {
  assignPreviewed,
  assignToday,
  currentCalls,
  previewAssign,
  shareTheirCallbacks,
  takeBackLeads,
  updateTarget,
  type AssignResult,
  type OverTarget,
  type PreviewResult,
} from "./actions";

type Preview = Extract<PreviewResult, { kind: "preview" }>["lists"];

const smallBtn = "rounded-md border border-zinc-300 px-2 py-1 text-xs hover:bg-zinc-100 disabled:opacity-50";
const primary =
  "btn";
const secondary =
  "btn-ghost";

export function AssignTable({
  rows,
  calling: initialCalling,
  avail,
  range,
}: {
  rows: PlanRow[];
  calling: NowCalling[];
  avail: Availability;
  range: DateRange;
}) {
  // "Calling now" refreshes on its own every 20 seconds, without reloading the table (typed numbers stay).
  const [calling, setCalling] = useState(initialCalling);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      currentCalls()
        .then((c) => {
          setCalling(c);
          setNow(Date.now());
        })
        .catch(() => {});
    }, 20_000);
    return () => clearInterval(t);
  }, []);

  // District each person gets leads from; not set = all districts, dealt in turn.
  const [district, setDistrict] = useState<Record<number, number>>({});
  // Typed numbers are kept as text so a bad entry can be pointed out instead of silently becoming 0.
  const suggested = () => Object.fromEntries(rows.map((r) => [r.id, String(r.toGive)]));
  const [give, setGive] = useState<Record<number, string>>(suggested);
  // When the server sends fresh numbers (after assigning, leave, take-back…), reset the boxes but keep the message.
  const [seenRows, setSeenRows] = useState(rows);
  if (seenRows !== rows) {
    setSeenRows(rows);
    setGive(suggested());
  }
  const [over, setOver] = useState<OverTarget[] | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [msg, setMsg] = useState<{ tone: "green" | "amber" | "red"; text: string; list?: string[] } | null>(null);
  const [busy, start] = useTransition();

  const count = (r: PlanRow) => (r.onLeave ? 0 : readCount(give[r.id] ?? "0"));
  const asks = rows.map((r) => ({ userId: r.id, name: r.name, count: count(r), districtId: district[r.id] || null }));
  const errors = planErrors(asks, avail, range);
  const total = asks.reduce((s, a) => s + (Number.isInteger(a.count) ? a.count : 0), 0);
  const blocked = busy || total === 0 || errors.length > 0;

  // Leads still free in each district after what the other rows have asked for from it.
  const askedIn = (id: number) => asks.filter((a) => a.districtId === id && a.count > 0).reduce((s, a) => s + a.count, 0);
  const districtOver = (id: number | undefined) => !!id && askedIn(id) > (avail.districts.find((d) => d.id === id)?.n ?? 0);

  const entries = () => rows.map((r) => ({ userId: r.id, give: count(r), districtId: district[r.id] || null }));

  const show = (res: AssignResult) => {
    if (res.kind === "confirm") return setOver(res.over);
    setOver(null);
    if (res.kind === "error") return setMsg({ tone: "red", text: "Nothing was assigned.", list: res.errors });
    setPreview(null);
    setMsg({ tone: res.tone, text: res.message });
  };

  const run = (mode: "check" | "cap" | "full") =>
    start(async () => show(await assignToday(entries(), range.from, range.to, mode)));

  const openPreview = () =>
    start(async () => {
      const res = await previewAssign(entries(), range.from, range.to);
      if (res.kind === "error") return setMsg({ tone: "red", text: "The list can't be made yet.", list: res.errors });
      setMsg(null);
      setPreview(res.lists);
    });

  const assignShown = () =>
    preview &&
    start(async () =>
      show(await assignPreviewed(preview.map((l) => ({ userId: l.userId, leadIds: l.leads.map((x) => x.id) })), range.from, range.to)),
    );

  const act = (fn: () => Promise<unknown>, done?: (v: unknown) => string) =>
    start(async () => {
      const v = await fn();
      if (done) setMsg({ tone: "green", text: done(v) });
    });

  return (
    <div className="mt-4 space-y-4">
      {msg && (
        <Alert tone={msg.tone}>
          {msg.text}
          {msg.list && (
            <ul className="mt-1 list-disc pl-5">
              {msg.list.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
        </Alert>
      )}
      <p className="text-sm text-zinc-500">
        New leads to give = daily target − callbacks and leads still in their list (− calls already made today). Pick a
        district to give someone leads from that district only; &quot;All districts&quot; deals a mix of the newest leads.
      </p>

      <div className={tableWrap}>
        <table className="w-full text-sm">
          <thead className={theadCls}>
            <tr>
              {[
                "Telecaller",
                "Calling now",
                "Daily target",
                "Yesterday",
                "Already in list",
                "Given today",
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
              const c = count(r);
              const bad = !Number.isInteger(c) || districtOver(district[r.id]);
              return (
                <tr key={r.id} className={r.onLeave ? "opacity-60" : ""}>
                  <td className={td}>
                    <Link href={`/queue?user=${r.id}`} title={`Open ${r.name}'s list`} className="font-medium hover:text-blue-700 hover:underline">
                      {r.name}
                    </Link>
                  </td>
                  <td className={td}>
                    <CallingNow c={calling.find((c) => c.userId === r.id)} now={now} />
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
                        if (v === r.target) return;
                        if (!Number.isInteger(v) || v < 0 || v > 1000) {
                          e.target.value = String(r.target);
                          return setMsg({ tone: "red", text: "A daily target must be a whole number from 0 to 1000." });
                        }
                        act(() => updateTarget(r.id, v));
                      }}
                      className="w-20 rounded-md border border-zinc-200 px-2 py-1 tabular-nums"
                    />
                  </td>
                  <td
                    className={`${td} tabular-nums ${short ? "font-medium text-red-600" : ""}`}
                    title={`${r.yesterday.day}: ${r.yesterday.made} calls of ${r.yesterday.target}`}
                  >
                    {r.yesterday.made} / {r.yesterday.target}
                  </td>
                  <td className={`${td} tabular-nums`}>
                    <Link href={`/queue?user=${r.id}`} className="text-blue-700 hover:underline" title={`Open ${r.name}'s list`}>
                      {r.alreadyInList}
                    </Link>
                  </td>
                  <td className={`${td} tabular-nums`}>
                    {r.newToday > 0 ? (
                      <Link href={`/assign/assigned?user=${r.id}`} className="text-blue-700 hover:underline" title="See the leads">
                        {r.newToday}
                      </Link>
                    ) : (
                      0
                    )}
                  </td>
                  <td className={td}>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      inputMode="numeric"
                      value={r.onLeave ? "0" : (give[r.id] ?? "0")}
                      disabled={r.onLeave}
                      aria-label={`New leads to give ${r.name}`}
                      aria-invalid={bad}
                      onChange={(e) => setGive({ ...give, [r.id]: e.target.value })}
                      className={`w-20 rounded-md border px-2 py-1 font-medium tabular-nums disabled:bg-zinc-100 ${
                        bad ? "border-red-400 bg-red-50 text-red-700" : "border-zinc-300"
                      }`}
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
                      className={`max-w-52 rounded-md border px-2 py-1 disabled:bg-zinc-100 ${
                        districtOver(district[r.id]) ? "border-red-400 bg-red-50" : "border-zinc-300"
                      }`}
                    >
                      <option value="">All districts ({n(avail.total)})</option>
                      {avail.districts.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} ({n(d.n)})
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className={`${td} tabular-nums`}>{r.callsMade}</td>
                  <td className={td}>
                    <div className="h-2 w-24 rounded bg-zinc-200">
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
                        className={smallBtn}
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
                        className={smallBtn}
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

      {errors.length > 0 && total > 0 && (
        <Alert tone="red">
          <ul className="list-disc pl-5">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </Alert>
      )}

      <div className="flex flex-wrap items-center justify-end gap-3">
        <span className="text-sm text-zinc-500">
          {n(total)} of {n(avail.total)} available {rangeLabel(range)}
        </span>
        <button onClick={openPreview} disabled={blocked} className={secondary}>
          Preview list
        </button>
        <button onClick={() => run("check")} disabled={blocked} className={primary}>
          {busy ? "Working…" : `Assign ${n(total)} leads`}
        </button>
      </div>

      {over && (
        <div role="dialog" aria-modal className="fixed inset-0 z-20 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-xl rounded-xl bg-white p-5 shadow-xl">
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
              <button onClick={() => setOver(null)} className="btn-ghost">
                Cancel
              </button>
              <button onClick={() => run("full")} disabled={busy} className="btn-ghost">
                Give the full numbers anyway
              </button>
              <button onClick={() => run("cap")} disabled={busy} className={primary}>
                Give only up to the target
              </button>
            </div>
          </div>
        </div>
      )}

      {preview && (
        <PreviewDialog
          lists={preview}
          range={range}
          busy={busy}
          districtName={(id) => avail.districts.find((d) => d.id === id)?.name ?? null}
          onClose={() => setPreview(null)}
          onAssign={assignShown}
        />
      )}
    </div>
  );
}

const ago = (ms: number) => {
  const m = Math.floor(ms / 60_000);
  return m < 1 ? "just now" : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
};

/** Live = her page reported in the last 90 seconds. Older = she had it open last (tab closed, or dialling on her phone). */
function CallingNow({ c, now }: { c?: NowCalling; now: number }) {
  if (!c) return <span className="text-xs text-zinc-400">—</span>;
  const live = now - Date.parse(c.seenAt) < 90_000;
  const label = c.name ?? `Lead ${c.leadId}`;
  return (
    <Link
      href={`/leads/${c.leadId}`}
      title={live ? `On this lead for ${ago(now - Date.parse(c.since))}` : `Last had this lead open ${ago(now - Date.parse(c.seenAt))} ago`}
      className="flex max-w-48 items-center gap-1.5 text-xs hover:underline"
    >
      <span className={`h-2 w-2 shrink-0 rounded-full ${live ? "bg-green-500" : "bg-zinc-300"}`} />
      <span className={`truncate ${live ? "font-medium text-zinc-800" : "text-zinc-500"}`}>{label}</span>
      <span className="shrink-0 text-zinc-400">{live ? ago(now - Date.parse(c.since)) : `${ago(now - Date.parse(c.seenAt))} ago`}</span>
    </Link>
  );
}

function PreviewDialog({
  lists,
  range,
  busy,
  districtName,
  onClose,
  onAssign,
}: {
  lists: Preview;
  range: DateRange;
  busy: boolean;
  districtName: (id: number) => string | null;
  onClose: () => void;
  onAssign: () => void;
}) {
  const [tab, setTab] = useState(lists[0]?.userId);
  const cur = lists.find((l) => l.userId === tab) ?? lists[0];
  const total = lists.reduce((s, l) => s + l.leads.length, 0);
  const csv = () => {
    const head = "Telecaller,Lead ID,Name,Mobile,District,Lead date,Source";
    const q = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const body = lists.flatMap((l) =>
      l.leads.map((x) => [l.name, x.id, x.name, x.mobile, x.district, x.leadDate, x.source].map(q).join(",")),
    );
    const url = URL.createObjectURL(new Blob([[head, ...body].join("\n")], { type: "text/csv" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "assignment-preview.csv" });
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div role="dialog" aria-modal className="fixed inset-0 z-20 flex items-center justify-center bg-black/40 p-4">
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col rounded-xl bg-white shadow-xl">
        <div className="border-b border-zinc-200 p-5">
          <h2 className="text-lg font-semibold">Preview: {total.toLocaleString("en-IN")} leads</h2>
          <p className="text-sm text-zinc-500">
            Nothing is assigned yet. Lead date {rangeLabel(range)}. Each lead appears in one list only.
          </p>
          <div className="mt-3 tabs">
            {lists.map((l) => (
              <button
                key={l.userId}
                onClick={() => setTab(l.userId)}
                className={`tab ${
                  l.userId === cur?.userId ? "tab-on" : ""
                }`}
              >
                {l.name} · {l.leads.length}
                {l.wouldHave > l.target && <span className="ml-1 text-red-600" title="Goes over the daily target">!</span>}
              </button>
            ))}
          </div>
          {cur && (
            <p className="mt-2 text-xs text-zinc-500">
              {cur.districtId ? `From ${districtName(cur.districtId)} only` : "Mix from all districts"} · list after this:{" "}
              <span className={cur.wouldHave > cur.target ? "font-medium text-red-600" : ""}>
                {cur.wouldHave} / {cur.target}
              </span>
            </p>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-auto px-5">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white">
              <tr>
                {["#", "Lead ID", "Name", "Mobile", "District", "Lead date", "Source"].map((h) => (
                  <th key={h} className={th}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className={tbodyCls}>
              {cur?.leads.map((x, i) => (
                <tr key={x.id}>
                  <td className={`${td} text-zinc-400`}>{i + 1}</td>
                  <td className={td}>
                    <Link href={`/leads/${x.id}`} target="_blank" className="text-blue-700 hover:underline">
                      {x.id}
                    </Link>
                  </td>
                  <td className={td}>{x.name ?? "—"}</td>
                  <td className={`${td} tabular-nums`}>{x.mobile}</td>
                  <td className={td}>{x.district ?? <span className="text-amber-700">No district</span>}</td>
                  <td className={`${td} tabular-nums`}>{x.leadDate ? formatDay(x.leadDate) : "—"}</td>
                  <td className={td}>{x.source ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 p-4">
          <button onClick={csv} className="text-sm text-blue-700 hover:underline">
            Download this list (CSV)
          </button>
          <div className="flex gap-2">
            <button onClick={onClose} className="btn-ghost">
              Close
            </button>
            <button onClick={onAssign} disabled={busy || total === 0} className={primary}>
              {busy ? "Assigning…" : `Assign these ${total.toLocaleString("en-IN")} leads`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
