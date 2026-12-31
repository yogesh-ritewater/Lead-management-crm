import { Link } from "@/router";
import { useEffect, useRef, useState, useTransition } from "react";
import { Alert, n, tbodyCls, td, th } from "@/components/ui";
import { type AssignFor,
  planErrors,
  PREFERRED_SOURCES,
  rangeLabel,
  readCount,
  type Availability,
  type DateRange,
} from "@/lib/assign/rules";
import type { NowCalling, PlanRow } from "@/lib/assign/service";
import { quietly } from "@/router/rpc";
import { formatDay } from "@/lib/day";
import {
  assignPreviewed,
  loadCurrentCalls,
  previewAssign,
  removeTodaysLeads,
  updateOldCalls,
  updatePreferredSource,
  updateTarget,
  type AssignResult,
  type PreviewResult,
} from "./actions";

type Preview = Extract<PreviewResult, { kind: "preview" }>["lists"];

// Assign today's table: white card, soft lines, compact cells.
const card =
  "overflow-x-auto border border-zinc-100 bg-white shadow-sm";
const hcell =
  "px-2.5 py-2.5 text-left align-bottom text-xs font-semibold uppercase leading-snug tracking-wide text-zinc-600";
const cell = "whitespace-nowrap px-2.5 py-2";
const primary = "btn";
const NO_ASSIGN = "Your access does not include assigning leads";

export function AssignTable({
  rows,
  calling: initialCalling,
  avail,
  range,
  which = "today",
  canAssign,
}: {
  rows: PlanRow[];
  calling: NowCalling[];
  avail: Availability & { sources?: { source: string; n: number }[] };
  range: DateRange;
  /** The day leads are given for: today, or tomorrow (the next working day). */
  which?: AssignFor;
  /** false = "Calling Manager (VO)": the assign boxes are shown but switched off (the server refuses too). */
  canAssign: boolean;
}) {
  // The Now column is live: the clock ticks every second, and who is calling is fetched again every 5 seconds
  // (quietly: no loading bar), without reloading the table (typed numbers stay).
  const [calling, setCalling] = useState(initialCalling);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1_000);
    let busyFetch = false;
    const poll = setInterval(() => {
      if (document.visibilityState !== "visible" || busyFetch) return;
      busyFetch = true;
      quietly(() => loadCurrentCalls())
        .then(setCalling)
        .catch(() => {})
        .finally(() => (busyFetch = false));
    }, 5_000);
    return () => {
      clearInterval(tick);
      clearInterval(poll);
    };
  }, []);

  // Typed numbers are kept as text so a bad entry can be pointed out instead of silently becoming 0.
  const suggested = () =>
    Object.fromEntries(rows.map((r) => [r.id, String(r.toGive)]));
  const [give, setGive] = useState<Record<number, string>>(suggested);
  // When the server sends fresh numbers (after assigning, leave, take-back…), reset the boxes but keep the message.
  // Someone who already got leads today: the manager picks, once per person, "clear today's leads, then
  // assign" or "assign more" (added on top). Asked in a popup when she clicks that person's box.
  const [choice, setChoice] = useState<Record<number, "clear" | "more">>({});
  const [asking, setAsking] = useState<PlanRow | null>(null);
  const clearUsers = () => rows.filter((r) => choice[r.id] === "clear").map((r) => r.id);
  // The table refreshes every 10 s. Numbers the manager typed stay; the others follow the fresh suggestion.
  // After an action of hers (assign, leave, take back…) every box starts again from the suggestion.
  const [typed, setTyped] = useState<Set<number>>(() => new Set());
  const resetAll = useRef(false);
  const [seenRows, setSeenRows] = useState(rows);
  if (seenRows !== rows) {
    setSeenRows(rows);
    const fresh = suggested();
    if (resetAll.current) {
      resetAll.current = false;
      setTyped(new Set());
      setGive(fresh);
    } else {
      setGive(Object.fromEntries(rows.map((r) => [r.id, typed.has(r.id) && give[r.id] !== undefined ? give[r.id] : fresh[r.id]])));
    }
  }
  const [preview, setPreview] = useState<Preview | null>(null);
  const [msg, setMsg] = useState<{
    tone: "green" | "amber" | "red";
    text: string;
    list?: string[];
  } | null>(null);
  const [busy, start] = useTransition();

  const count = (r: PlanRow) => (r.onLeave || r.oldCalls || !canAssign ? 0 : readCount(give[r.id] ?? "0"));
  const asks = rows.map((r) => ({
    userId: r.id,
    name: r.name,
    count: count(r),
  }));
  const errors = planErrors(asks, avail, range);
  const total = asks.reduce(
    (s, a) => s + (Number.isInteger(a.count) ? a.count : 0),
    0,
  );
  const blocked = busy || total === 0 || errors.length > 0;

  const entries = () => rows.map((r) => ({ userId: r.id, give: count(r) }));

  const show = (res: AssignResult) => {
    if (res.kind === "error")
      return setMsg({
        tone: "red",
        text: "Nothing was assigned.",
        list: res.errors,
      });
    setPreview(null);
    setMsg({ tone: res.tone, text: res.message });
  };

  const openPreview = () =>
    start(async () => {
      const res = await previewAssign(entries(), range.from, range.to, clearUsers(), which);
      if (res.kind === "error")
        return setMsg({
          tone: "red",
          text: "The list can't be made yet.",
          list: res.errors,
        });
      setMsg(null);
      setPreview(res.lists);
    });

  const assignShown = () =>
    preview &&
    start(async () =>
      show(
        await assignPreviewed(
          preview.map((l) => ({
            userId: l.userId,
            leadIds: l.leads.map((x) => x.id),
          })),
          range.from,
          range.to,
          clearUsers(),
          which,
        ),
      ),
    );

  const act = (fn: () => Promise<unknown>, done?: (v: unknown) => string) =>
    start(async () => {
      resetAll.current = true;
      const v = await fn();
      if (done) setMsg({ tone: "green", text: done(v) });
    });

  // On = new leads from here, off = old leads (Recall old leads). Numbers typed for the others stay.
  const switchNew = (r: PlanRow, on: boolean) =>
    start(async () => {
      setTyped((t) => new Set([...t].filter((id) => id !== r.id)));
      setChoice(({ [r.id]: _, ...rest }) => rest);
      await updateOldCalls(r.id, !on);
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

      <div className={card}>
        <table className="w-full text-sm">
          <thead className="border-b border-zinc-200">
            <tr>
              {[
                "Telecaller",
                "Now",
                "Daily target",
                "Yesterday",
                which === "tomorrow" ? "Given for tomorrow" : "Given today",
                "New leads to give",
                "Lead source",
                "Her districts",
                "Calls made",
                "Progress",
              ].map((h) => (
                <th
                  key={h}
                  className={hcell}
                  title={
                    h === "Now"
                      ? "On a call (green, click to open the lead) · Online, between calls (blue) · Offline (grey). Below: when she last saved a call."
                      : h === "Lead source"
                        ? "Optional. Her leads of this source are given first; other leads fill the room left."
                        : undefined
                  }
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200">
            {rows.map((r) => {
              const short = r.yesterday.made < r.yesterday.target;
              const pct = r.target
                ? Math.min(100, Math.round((r.callsMade / r.target) * 100))
                : 0;
              const c = count(r);
              const bad = !Number.isInteger(c);
              return (
                <tr key={r.id} className={r.onLeave ? "opacity-60" : ""}>
                  <td className={cell}>
                    <Link
                      href={`/queue?user=${r.id}`}
                      title={`Open ${r.name}'s list`}
                      className="font-semibold text-zinc-900 hover:text-blue-700 hover:underline"
                    >
                      {r.name}
                    </Link>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={!r.oldCalls}
                      aria-label={`${r.name} gets new leads`}
                      disabled={busy || !canAssign}
                      title={!canAssign ? NO_ASSIGN : r.oldCalls ? "Off: gets old leads on Recall old leads. Click to give new leads again." : "On: gets new leads here. Click to move to old leads."}
                      onClick={() => switchNew(r, r.oldCalls)}
                      className="mt-1 flex items-center gap-1.5 text-xs text-zinc-600 disabled:opacity-60"
                    >
                      <span className={`flex h-4 w-7 items-center rounded-full p-0.5 transition-colors ${r.oldCalls ? "bg-zinc-300" : "bg-blue-600"}`}>
                        <span className={`h-3 w-3 rounded-full bg-white transition-transform ${r.oldCalls ? "" : "translate-x-3"}`} />
                      </span>
                      {r.oldCalls ? "Off · Old leads" : "On · New leads"}
                    </button>
                  </td>
                  <td className={cell}>
                    <CallingNow
                      c={calling.find((c) => c.userId === r.id)}
                      now={now}
                    />
                  </td>
                  <td className={cell}>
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
                          return setMsg({
                            tone: "red",
                            text: "A daily target must be a whole number from 0 to 1000.",
                          });
                        }
                        act(() => updateTarget(r.id, v));
                      }}
                      className="w-20 rounded-md border border-transparent !bg-zinc-100 px-3 py-1 tabular-nums focus:border-blue-400 focus:!bg-white"
                    />
                  </td>
                  <td
                    className={`${cell} tabular-nums ${short ? "font-medium text-red-600" : ""}`}
                    title={`${r.yesterday.day}: ${r.yesterday.made} calls of ${r.yesterday.target}`}
                  >
                    {r.yesterday.made} / {r.yesterday.target}
                  </td>
                  <td className={`${cell} tabular-nums`}>
                    {r.newToday > 0 ? (
                      <Link
                        href={`/queue?user=${r.id}`}
                        className="font-medium text-blue-600 hover:underline"
                        title={`Open ${r.name}'s list`}
                      >
                        {r.newToday}
                      </Link>
                    ) : (
                      0
                    )}
                  </td>
                  <td className={cell}>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      inputMode="numeric"
                      value={r.onLeave || r.oldCalls || !canAssign ? "0" : (give[r.id] ?? "0")}
                      disabled={r.onLeave || r.oldCalls || !canAssign}
                      title={!canAssign ? NO_ASSIGN : r.oldCalls ? `${r.name} is on old leads: give them on Recall old leads.` : undefined}
                      aria-label={`New leads to give ${r.name}`}
                      aria-invalid={bad}
                      onFocus={() => r.newToday > 0 && !choice[r.id] && setAsking(r)}
                      onChange={(e) => {
                        setGive({ ...give, [r.id]: e.target.value });
                        setTyped((t) => new Set(t).add(r.id));
                      }}
                      className={`w-20 rounded-md border px-3 py-1 tabular-nums disabled:!bg-zinc-100 disabled:text-zinc-400 ${
                        bad
                          ? "border-red-400 bg-red-50 text-red-700"
                          : "border-zinc-300 bg-white"
                      }`}
                    />
                    {choice[r.id] && (
                      <button
                        type="button"
                        onClick={() => setAsking(r)}
                        className="ml-2 text-xs text-blue-700 hover:underline"
                        title="Change"
                      >
                        {choice[r.id] === "clear" ? "Clear first" : "Add more"}
                      </button>
                    )}
                  </td>
                  <td className={cell}>
                    <select
                      key={r.preferredSource ?? ""}
                      defaultValue={r.preferredSource ?? ""}
                      disabled={!canAssign}
                      title={canAssign ? undefined : NO_ASSIGN}
                      aria-label={`${r.name} lead source given first`}
                      onChange={(e) => act(() => updatePreferredSource(r.id, e.target.value))}
                      className={`rounded-md border px-2 py-1 disabled:!bg-zinc-100 disabled:opacity-70 ${
                        r.preferredSource ? "border-blue-300 bg-blue-50 font-medium text-blue-800" : "border-zinc-300 bg-white text-zinc-500"
                      }`}
                    >
                      <option value="">Any source</option>
                      {(avail.sources ?? PREFERRED_SOURCES.map((source) => ({ source, n: 0 }))).map((x) => (
                        <option key={x.source} value={x.source}>
                          {x.source} ({n(x.n)})
                        </option>
                      ))}
                    </select>
                  </td>
                  <td
                    className={`${cell} max-w-40 truncate`}
                    title={r.districts.join(", ") || undefined}
                  >
                    {canAssign ? (
                      <Link
                        href="/assign/districts"
                        className="text-zinc-600 hover:text-blue-700 hover:underline"
                      >
                        {r.districts.join(", ") || <span className="text-zinc-400">None set</span>}
                      </Link>
                    ) : (
                      <span className="text-zinc-400">{r.districts.join(", ") || "None set"}</span>
                    )}
                  </td>
                  <td className={`${cell} tabular-nums`}>{r.callsMade}</td>
                  <td className={cell}>
                    <div
                      className="h-2 w-20 rounded-full bg-zinc-200"
                      title={`${pct}% of the daily target`}
                    >
                      <div
                        className="h-2 rounded-full bg-green-600"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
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

      {canAssign && <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2">
        <span className="text-sm text-zinc-600">
          {n(total)} of {n(avail.total)} available {rangeLabel(range)}
        </span>
        {/* One button: it shows the exact list first; "Assign these leads" in the list gives them out. */}
        <button
          onClick={openPreview}
          disabled={blocked}
          className={`${primary} whitespace-nowrap`}
        >
          {busy ? "Working…" : `Assign ${n(total)} leads`}
        </button>
      </div>}

      {asking && (
        <AgainDialog
          row={asking}
          onPick={(c) => {
            setChoice({ ...choice, [asking.id]: c });
            setAsking(null);
          }}
          onClose={() => setAsking(null)}
          onRemove={() => {
            const r = asking;
            setAsking(null);
            act(
              () => removeTodaysLeads(r.id, which),
              (v) => `Removed ${v} of today's uncalled leads from ${r.name}. They are back in Unassigned.`,
            );
          }}
        />
      )}
      {preview && (
        <PreviewDialog
          lists={preview}
          range={range}
          busy={busy}
          onClose={() => setPreview(null)}
          onAssign={assignShown}
        />
      )}
    </div>
  );
}

export const ago = (ms: number) => {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(sec / 60);
  return sec < 60 ? "just now" : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
};

/** IST clock time, e.g. "10:41 am"; and whether two moments fall on the same IST day. */
const clockFmt = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });
const dayFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
const clock = (t: number) => clockFmt.format(t).replace(/\s?(AM|PM)$/i, (m) => " " + m.trim().toLowerCase());
export const sameDay = (a: number, b: number) => dayFmt.format(a) === dayFmt.format(b);
/** "10:41 am (4 min ago)" today; "17 Dec, 6:42 pm" on an earlier day. */
export const when = (t: number, now: number) => (sameDay(t, now) ? `${clock(t)} (${now - t < 60_000 ? "just now" : `${ago(now - t)} ago`})` : `${dayFmt.format(t)}, ${clock(t)}`);

/**
 * One small dot (green = on a lead, click opens it; blue = in the CRM between calls; grey = offline) and, beside it,
 * how long ago she last saved a call. Details on hover.
 */
function CallingNow({ c, now }: { c?: NowCalling; now: number }) {
  const seen = c?.seenAt ? Date.parse(c.seenAt) : null;
  const live = seen !== null && now - seen < 90_000;
  const state = !live ? "off" : c!.leadId ? "calling" : "active";
  const dot = {
    calling: "bg-green-500 ring-green-200",
    active: "bg-blue-500 ring-blue-200",
    off: "bg-zinc-300 ring-transparent",
  }[state];
  const since = c?.since ? ago(now - Date.parse(c.since)) : "";
  const last = c?.lastCallAt ? Date.parse(c.lastCallAt) : null;
  const title = [
    state === "calling"
      ? `Calling: ${c!.name ?? `Lead ${c!.leadId}`} (for ${since})`
      : state === "active"
        ? `Active in the CRM, between calls (${since})`
        : seen
          ? `Offline · last seen ${ago(now - seen)} ago`
          : "Offline · not seen today",
    last
      ? `Last call saved ${ago(now - last)} ago`
      : "No call saved in the app yet",
  ].join(" · ");
  const mark = (
    <span
      className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ring-4 ${dot} ${state === "calling" ? "animate-pulse" : ""}`}
    />
  );
  const word =
    state === "calling"
      ? `On a call · ${since}`
      : state === "active"
        ? "Online"
        : seen && sameDay(seen, now)
          ? `Offline since ${clock(seen)}`
          : "Offline";
  const wordCls = { calling: "text-green-700", active: "text-blue-700", off: "text-zinc-500" }[state];
  const body = (
    <>
      {mark}
      <span className="leading-tight">
        <span className={`block text-xs font-medium ${wordCls}`}>{word}</span>
        <span className="block whitespace-nowrap text-[11px] tabular-nums text-zinc-500">
          {last ? `Last call ${when(last, now)}` : "No call yet"}
        </span>
      </span>
    </>
  );
  return state === "calling" ? (
    <Link
      href={`/leads/${c!.leadId}`}
      title={title}
      aria-label={title}
      className="inline-flex items-center gap-2 p-1"
    >
      {body}
    </Link>
  ) : (
    <span
      title={title}
      aria-label={title}
      className="inline-flex items-center gap-2 p-1"
    >
      {body}
    </span>
  );
}

function PreviewDialog({
  lists,
  range,
  busy,
  onClose,
  onAssign,
}: {
  lists: Preview;
  range: DateRange;
  busy: boolean;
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
      l.leads.map((x) =>
        [l.name, x.id, x.name, x.mobile, x.district, x.leadDate, x.source]
          .map(q)
          .join(","),
      ),
    );
    const url = URL.createObjectURL(
      new Blob([[head, ...body].join("\n")], { type: "text/csv" }),
    );
    const a = Object.assign(document.createElement("a"), {
      href: url,
      download: "assignment-preview.csv",
    });
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      role="dialog"
      aria-modal
      className="fixed inset-0 z-20 flex items-center justify-center bg-black/40 p-4"
    >
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col rounded-xl bg-white shadow-xl">
        <div className="border-b border-zinc-200 p-4">
          <h2 className="text-lg font-semibold">
            Preview: {total.toLocaleString("en-IN")} leads
          </h2>
          <p className="text-sm text-zinc-500">
            Check the list, then click Assign. Nothing is assigned yet. Lead
            date {rangeLabel(range)}. Each lead appears in one list only.
          </p>
          {lists.some((l) => l.clears > 0) && (
            <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
              Assigning again today: first clears today&apos;s uncalled leads (
              {lists
                .filter((l) => l.clears > 0)
                .map((l) => `${l.name} ${l.clears}`)
                .join(", ")}
              ), then gives these lists. Leads already called stay with her.
            </p>
          )}
          {lists.some((l) => l.wouldHave > l.target) && (
            <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              Over the daily target:{" "}
              {lists
                .filter((l) => l.wouldHave > l.target)
                .map((l) => `${l.name} ${l.wouldHave} / ${l.target}`)
                .join(", ")}
              . Lower her number on the page if that is too many.
            </p>
          )}
          <div className="mt-3 tabs">
            {lists.map((l) => (
              <button
                key={l.userId}
                onClick={() => setTab(l.userId)}
                className={`tab ${l.userId === cur?.userId ? "tab-on" : ""}`}
              >
                {l.name} · {l.leads.length}
                {l.wouldHave > l.target && (
                  <span
                    className="ml-1 text-red-600"
                    title="Goes over the daily target"
                  >
                    !
                  </span>
                )}
              </button>
            ))}
          </div>
          {cur && (
            <p className="mt-2 text-xs text-zinc-500">
              {cur.districts.length ? (
                <>
                  {cur.own} from her districts ({cur.districts.join(", ")}), {cur.leads.length - cur.own} unmapped
                </>
              ) : (
                <>{cur.leads.length} leads (no districts set: any district)</>
              )}
              {cur.leads.length < cur.asked && (
                <span className="font-medium text-amber-700">
                  {" "}
                  · only {cur.leads.length} of {cur.asked}: not enough leads
                </span>
              )}{" "}
              · list after this:{" "}
              <span
                className={
                  cur.wouldHave > cur.target ? "font-medium text-red-600" : ""
                }
              >
                {cur.wouldHave} / {cur.target}
              </span>
            </p>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-auto px-5">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white">
              <tr>
                {[
                  "#",
                  "Lead ID",
                  "Name",
                  "Mobile",
                  "District",
                  "Lead date",
                  "Source",
                ].map((h) => (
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
                    <Link
                      href={`/leads/${x.id}`}
                      target="_blank"
                      className="text-blue-700 hover:underline"
                    >
                      {x.id}
                    </Link>
                  </td>
                  <td className={td}>{x.name ?? "—"}</td>
                  <td className={`${td} tabular-nums`}>{x.mobile}</td>
                  <td className={td}>
                    {x.district ?? (
                      <span className="text-amber-700">No district</span>
                    )}
                  </td>
                  <td className={`${td} tabular-nums`}>
                    {x.leadDate ? formatDay(x.leadDate) : "—"}
                  </td>
                  <td className={td}>{x.source ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 p-4">
          <button
            onClick={csv}
            className="text-sm text-blue-700 hover:underline"
          >
            Download this list (CSV)
          </button>
          <div className="flex gap-2">
            <button onClick={onClose} className="btn-ghost">
              Close
            </button>
            <button
              onClick={onAssign}
              disabled={busy || total === 0}
              className={primary}
            >
              {busy
                ? "Assigning…"
                : `Assign these ${total.toLocaleString("en-IN")} leads`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Clicking the leads box of someone who already got leads today: clear today's uncalled leads first, or add more. */
function AgainDialog({
  row,
  onPick,
  onClose,
  onRemove,
}: {
  row: PlanRow;
  onPick: (c: "clear" | "more") => void;
  onClose: () => void;
  onRemove: () => void;
}) {
  return (
    <div
      role="dialog"
      aria-modal
      className="fixed inset-0 z-30 flex items-center justify-center bg-black/40 p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="w-full max-w-xl rounded-xl bg-white p-5 shadow-xl">
        <h2 className="text-lg font-semibold">{row.name} already got leads today</h2>
        <ul className="mt-3 space-y-1 text-sm text-zinc-700">
          <li>
            Given today, not called yet: <b>{row.uncalledToday}</b>
          </li>
          <li>
            Calls made today: <b>{row.callsMade}</b> (those leads stay with her either way)
          </li>
        </ul>
        <p className="mt-3 text-sm text-zinc-600">
          <b>Clear and assign</b>: today&apos;s {row.uncalledToday} uncalled leads go back to Unassigned, then she gets
          the number you type as a fresh set.
          <br />
          <b>Assign more</b>: she keeps today&apos;s leads and gets the new ones on top.
          <br />
          <b>Remove</b>: takes today&apos;s {row.uncalledToday} uncalled leads back now, without giving new ones.
        </p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            className="btn-danger mr-auto"
            disabled={row.uncalledToday === 0}
            title={row.uncalledToday === 0 ? "Nothing to remove: she has called all of today's leads" : undefined}
            onClick={() => {
              if (
                window.confirm(
                  `Remove ${row.uncalledToday} of today's uncalled leads from ${row.name}? They go back to Unassigned. Leads she has called stay with her.`,
                )
              )
                onRemove();
            }}
          >
            Remove
          </button>
          <button
            type="button"
            className="btn-ghost"
            disabled={row.uncalledToday === 0}
            title={row.uncalledToday === 0 ? "Nothing to clear: she has called all of today's leads" : undefined}
            onClick={() => onPick("clear")}
          >
            Clear today&apos;s old leads, then assign
          </button>
          <button type="button" className="btn" onClick={() => onPick("more")}>
            Assign more
          </button>
        </div>
      </div>
    </div>
  );
}
