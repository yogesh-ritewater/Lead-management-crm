import { useRef, useState, useTransition } from "react";
import { Link } from "@/router";
import { Alert, n, tableWrap, tbodyCls, td, th, theadCls } from "@/components/ui";
import { type PreferredSource, readCount, readSource } from "@/lib/assign/rules";
import { formatDay } from "@/lib/day";
import { kindLabel, MAX_PER_PERSON, type RecallParams } from "@/lib/recall/rules";
import { assignRecallLeads, loadRecallPreview, removeRecallLeads, type RecallPreview } from "./actions";
import type { loadRecallPage } from "./data";

type Lists = Extract<RecallPreview, { kind: "preview" }>["lists"];
type Page = Awaited<ReturnType<typeof loadRecallPage>>;

/** One row per telecaller: what is on her list for the day, and how many old leads to add to it. */
export function RecallTable({ people, waiting, sources, total, params, day, which, canAssign }: {
  people: Page["people"];
  waiting: Page["counts"]["waiting"];
  sources: Page["counts"]["sources"];
  total: number;
  params: RecallParams;
  day: string;
  which: Page["which"];
  canAssign: boolean;
}) {
  const [give, setGive] = useState<Record<number, string>>({});
  // Lead source given first: starts as set on Assign today. Changing it here is for this page only, nothing is saved.
  const [picked, setPicked] = useState<Record<number, PreferredSource | null>>({});
  const sourceOf = (p: Page["people"][number]) => (p.id in picked ? picked[p.id] : p.preferredSource);
  // The preview keeps the day it was made for.
  const [preview, setPreview] = useState<{ lists: Lists; day: string; clear: number[] } | null>(null);
  const [msg, setMsg] = useState<{ tone: "green" | "red"; lines: string[] } | null>(null);
  const [busy, start] = useTransition();
  // Someone who already has recall leads for the day: "clear them first" or "assign more", asked once, as on Assign today.
  const [choice, setChoice] = useState<Record<number, "clear" | "more">>({});
  const [asking, setAsking] = useState<Page["people"][number] | null>(null);
  const boxes = useRef<Record<number, HTMLInputElement | null>>({});
  const due = (id: number) => waiting.find((w) => w.userId === id)?.n ?? 0;

  const asks = people.map((p) => ({ userId: p.id, count: p.onLeave || !p.oldCalls ? 0 : readCount(give[p.id] ?? ""), source: sourceOf(p) }));
  const bad = asks.some((a) => Number.isNaN(a.count) || a.count > MAX_PER_PERSON);
  const asked = asks.reduce((s, a) => s + (a.count || 0), 0);
  // Cleared leads can be given again, so they count as available.
  const clear = asks.filter((a) => a.count > 0 && choice[a.userId] === "clear").map((a) => a.userId);
  const available = total + clear.reduce((s, id) => s + due(id), 0);

  const run = (fn: () => Promise<void>) =>
    start(async () => {
      setMsg(null);
      try {
        await fn();
      } catch (e) {
        setMsg({ tone: "red", lines: [e instanceof Error ? e.message : "Something went wrong. Try again."] });
      }
    });
  const openPreview = () =>
    run(async () => {
      const r = await loadRecallPreview(asks, params, which, clear);
      if (!r) return; // signed out
      if (r.kind === "error") setMsg({ tone: "red", lines: r.errors });
      else setPreview({ lists: r.lists, day, clear });
    });
  const assign = () =>
    run(async () => {
      if (!preview) return;
      const r = await assignRecallLeads(preview.lists.map((l) => ({ userId: l.userId, leadIds: l.leads.map((x) => x.id) })), preview.day, preview.clear);
      setPreview(null);
      if (!r) return;
      if (r.kind === "error") return setMsg({ tone: "red", lines: r.errors });
      setGive({});
      setChoice({});
      setMsg({ tone: "green", lines: [r.message] });
    });
  const remove = (p: Page["people"][number]) =>
    run(async () => {
      setAsking(null);
      const v = await removeRecallLeads(p.id, which);
      setMsg({ tone: "green", lines: [`Took back ${n(v)} uncalled recall leads from ${p.name}. They are as they were before and can be recalled again.`] });
    });

  return (
    <div className="mt-4 space-y-4">
      {msg && (
        <Alert tone={msg.tone}>
          {msg.lines.map((l) => (
            <div key={l}>{l}</div>
          ))}
        </Alert>
      )}
      {!people.some((p) => p.oldCalls) && (
        <Alert tone="amber">
          Everyone is on new leads. To give old leads, switch a telecaller off on{" "}
          <Link href="/assign" className="font-medium underline">
            Assign today
          </Link>
          .
        </Alert>
      )}
      <div className={tableWrap}>
        <table className="w-full text-sm">
          <thead className={theadCls}>
            <tr>
              {["Telecaller", "Old leads to give", "Lead source", "Districts", "Recall leads due", "All callbacks due", "New leads", "Calls made", "Daily target"].map((h) => (
                <th key={h} className={th}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className={tbodyCls}>
            {people.map((p) => (
              <tr key={p.id}>
                <td className={`${td} font-medium`}>{p.name}</td>
                <td className={td}>
                  {p.onLeave ? (
                    <span className="text-zinc-500">On leave</span>
                  ) : !p.oldCalls ? (
                    <span className="text-xs text-zinc-500">On new leads</span>
                  ) : (
                    <input
                      ref={(el) => {
                        boxes.current[p.id] = el;
                      }}
                      onFocus={() => due(p.id) > 0 && !choice[p.id] && setAsking(p)}
                      // Left empty: the choice is forgotten, so the next click asks again.
                      onBlur={() => !give[p.id] && setChoice(({ [p.id]: _, ...rest }) => rest)}
                      inputMode="numeric"
                      aria-label={`Old leads to give ${p.name}`}
                      placeholder="0"
                      disabled={!canAssign || busy}
                      value={give[p.id] ?? ""}
                      onChange={(e) => setGive({ ...give, [p.id]: e.target.value })}
                      className="w-24 rounded-md border border-zinc-300 px-2 py-1 tabular-nums disabled:bg-zinc-100"
                    />
                  )}
                  {choice[p.id] === "clear" && !p.onLeave && p.oldCalls && (
                    <button type="button" onClick={() => setAsking(p)} disabled={busy} className="ml-2 text-xs text-blue-700 hover:underline" title="Change">
                      Clear first
                    </button>
                  )}
                </td>
                <td className={td}>
                  <select
                    value={sourceOf(p) ?? ""}
                    disabled={!canAssign || busy || p.onLeave || !p.oldCalls}
                    aria-label={`${p.name} lead source given first`}
                    title="Her leads of this source are given first; other leads fill the room left."
                    onChange={(e) => setPicked({ ...picked, [p.id]: readSource(e.target.value) })}
                    className={`rounded-md border px-2 py-1 disabled:!bg-zinc-100 disabled:opacity-70 ${
                      sourceOf(p) ? "border-blue-300 bg-blue-50 font-medium text-blue-800" : "border-zinc-300 bg-white text-zinc-500"
                    }`}
                  >
                    <option value="">Any source</option>
                    {sources.map((x) => (
                      <option key={x.source} value={x.source}>
                        {x.source} ({n(x.n)})
                      </option>
                    ))}
                  </select>
                </td>
                <td className="max-w-40 truncate px-3 py-2" title={p.districts.join(", ") || undefined}>
                  {canAssign ? (
                    <Link href="/assign/districts" className="text-zinc-600 hover:text-blue-700 hover:underline">
                      {p.districts.join(", ") || <span className="text-zinc-400">None set</span>}
                    </Link>
                  ) : (
                    <span className="text-zinc-400">{p.districts.join(", ") || "None set"}</span>
                  )}
                </td>
                <td className={`${td} tabular-nums`}>{n(due(p.id))}</td>
                <td className={`${td} tabular-nums`}>{n(p.callbacks)}</td>
                <td className={`${td} tabular-nums`}>{n(p.newLeads)}</td>
                <td className={`${td} tabular-nums`}>{which === "today" ? n(p.callsMade) : "—"}</td>
                <td className={`${td} tabular-nums`}>{n(p.target)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-4 text-sm">
        {bad ? (
          <span className="text-red-700">Type whole numbers, at most {MAX_PER_PERSON} for each telecaller.</span>
        ) : asked > available ? (
          <span className="text-red-700">
            Only {n(available)} old leads match these filters. You asked for {n(asked)}.
          </span>
        ) : (
          <span className="text-zinc-600">
            {n(asked)} of {n(available)} old leads
          </span>
        )}
        <button className="btn" onClick={openPreview} disabled={!canAssign || busy || bad || !asked || asked > available}>
          {busy && !preview ? "Loading…" : "Preview"}
        </button>
      </div>
      {asking && (
        <AgainDialog
          person={asking}
          due={due(asking.id)}
          day={day}
          which={which}
          onPick={(c) => {
            const id = asking.id;
            setChoice({ ...choice, [id]: c });
            setAsking(null);
            setTimeout(() => boxes.current[id]?.focus(), 50);
          }}
          onClose={() => setAsking(null)}
          onRemove={() => remove(asking)}
        />
      )}
      {preview && <PreviewDialog lists={preview.lists} clears={preview.clear.map((id) => ({ id, n: due(id) }))} day={preview.day} busy={busy} onClose={() => setPreview(null)} onAssign={assign} />}
    </div>
  );
}

function PreviewDialog({ lists, clears, day, busy, onClose, onAssign }: { lists: Lists; clears: { id: number; n: number }[]; day: string; busy: boolean; onClose: () => void; onAssign: () => void }) {
  const [who, setWho] = useState(lists[0].userId);
  const shown = lists.find((l) => l.userId === who) ?? lists[0];
  const total = lists.reduce((s, l) => s + l.leads.length, 0);
  const clearing = clears.find((c) => c.id === shown.userId)?.n ?? 0;
  return (
    <div role="dialog" aria-modal aria-label="Preview old leads" className="fixed inset-0 z-30 flex items-center justify-center bg-black/40 p-4" onClick={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col rounded-xl bg-white shadow-xl">
        <div className="border-b border-zinc-200 p-4">
          <h2 className="text-lg font-semibold">Old leads to call on {formatDay(day, true)}</h2>
          <div className="tabs mt-3">
            {lists.map((l) => (
              <button key={l.userId} type="button" onClick={() => setWho(l.userId)} className={`tab ${l.userId === shown.userId ? "tab-on" : ""}`}>
                {l.name} ({l.leads.length < l.asked ? `${l.leads.length} of ${l.asked}` : l.leads.length})
              </button>
            ))}
          </div>
          <p className="mt-2 text-sm text-zinc-600">
            {n(shown.leads.filter((l) => l.own).length)} from her districts, {n(shown.leads.filter((l) => !l.own).length)} others
            {clearing > 0 && <b className="font-medium text-amber-800"> · the {n(clearing)} uncalled recall leads she has now are taken back first</b>}
          </p>
        </div>
        <div className="overflow-auto">
          <table className="w-full text-sm">
            <thead className={`${theadCls} sticky top-0`}>
              <tr>
                {["Lead ID", "Name", "Mobile", "District", "Source", "Last remark", "Last called", "Now with"].map((h) => (
                  <th key={h} className={th}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className={tbodyCls}>
              {shown.leads.map((l) => (
                <tr key={l.id}>
                  <td className={`${td} tabular-nums`}>{l.id}</td>
                  <td className={td}>{l.name ?? "—"}</td>
                  <td className={`${td} tabular-nums`}>{l.mobile}</td>
                  <td className={`${td} ${l.own ? "font-medium text-blue-800" : ""}`}>{l.district ?? "—"}</td>
                  <td className={td}>{l.source ?? "—"}</td>
                  <td className={td}>{kindLabel(l.kind)}</td>
                  <td className={`${td} tabular-nums`}>{l.calledOn ? formatDay(l.calledOn) : "—"}</td>
                  <td className={td}>{l.owner ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex justify-end gap-2 border-t border-zinc-200 p-4">
          <button className="btn-ghost" onClick={onClose} disabled={busy}>
            Close
          </button>
          <button className="btn" onClick={onAssign} disabled={busy || !total}>
            {busy ? "Assigning…" : `Assign these ${n(total)} leads`}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Clicking the box of someone who already has recall leads for the day: clear them first, or add more (as on Assign today). */
function AgainDialog({ person, due, day, which, onPick, onClose, onRemove }: {
  person: Page["people"][number];
  due: number;
  day: string;
  which: Page["which"];
  onPick: (c: "clear" | "more") => void;
  onClose: () => void;
  onRemove: () => void;
}) {
  return (
    <div role="dialog" aria-modal aria-label={`${person.name} already has recall leads`} className="fixed inset-0 z-30 flex items-center justify-center bg-black/40 p-4" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-xl rounded-xl bg-white p-5 shadow-xl">
        <h2 className="text-lg font-semibold">
          {person.name} already has recall leads for {which === "today" ? "today" : formatDay(day, true)}
        </h2>
        <ul className="mt-3 space-y-1 text-sm text-zinc-700">
          <li>
            Recall leads given, not called yet: <b>{n(due)}</b>
          </li>
          {which === "today" && (
            <li>
              Calls made today: <b>{n(person.callsMade)}</b> (those leads stay with her either way)
            </li>
          )}
        </ul>
        <p className="mt-3 text-sm text-zinc-600">
          <b>Clear and assign</b>: these {n(due)} leads go back to how they were, then she gets the number you type as a fresh set.
          <br />
          <b>Assign more</b>: she keeps them and gets the new ones on top.
          <br />
          <b>Remove</b>: takes these {n(due)} leads back now, without giving new ones.
        </p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            className="btn-danger mr-auto"
            disabled={!due}
            onClick={() => window.confirm(`Take back ${n(due)} uncalled recall leads from ${person.name}? Leads she has called stay with her.`) && onRemove()}
          >
            Remove
          </button>
          <button type="button" className="btn-ghost" disabled={!due} onClick={() => onPick("clear")}>
            Clear old leads, then assign
          </button>
          <button type="button" className="btn" onClick={() => onPick("more")}>
            Assign more
          </button>
        </div>
      </div>
    </div>
  );
}
