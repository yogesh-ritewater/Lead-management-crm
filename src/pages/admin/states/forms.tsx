import { useRouter } from "@/router";
import { useActionState, useEffect, useState, useTransition } from "react";
import { Alert } from "@/components/ui";
import {
  addDistrictsAction,
  addStateAction,
  deleteDistrictAction,
  deleteStateAction,
  renameStateAction,
  setAliasesAction,
  setStateActiveAction,
  type StateFormResult,
} from "./actions";

const input = "mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900";

function Result({ r }: { r: StateFormResult }) {
  if (!r) return null;
  return r.ok ? <Alert tone="green">{r.message}</Alert> : <Alert tone="red">{r.error}</Alert>;
}

export function AddStateForm() {
  const router = useRouter();
  const [r, action, busy] = useActionState(addStateAction, null);
  // Open the new state, so its districts can be added straight away.
  useEffect(() => {
    if (r?.ok && r.stateId) router.push(`/admin/states?state=${r.stateId}`);
  }, [r, router]);
  return (
    <form action={action} className="space-y-3">
      <div className="grid grid-cols-[1fr_6rem] gap-2">
        <label className="text-sm">
          State name
          <input name="name" required maxLength={60} placeholder="e.g. Gujarat" className={input} />
        </label>
        <label className="text-sm">
          Code
          <input name="code" required maxLength={4} placeholder="GJ" className={`${input} uppercase`} />
        </label>
      </div>
      <button disabled={busy} className="btn btn-sm">
        {busy ? "Adding…" : "Add state"}
      </button>
      <Result r={r} />
    </form>
  );
}

/** The open state's name, with Rename beside it. */
export function StateTitle({ id, name, districts }: { id: number; name: string; districts: number }) {
  const [busy, start] = useTransition();
  const [text, setText] = useState<string | null>(null);
  const [r, setR] = useState<StateFormResult>(null);
  if (text === null)
    return (
      <h2 className="font-semibold">
        {name} · {districts} districts
        <button type="button" onClick={() => setText(name)} className="ml-3 text-xs font-normal text-blue-700 hover:underline">
          Rename
        </button>
      </h2>
    );
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await renameStateAction(id, text);
          setR(res);
          if (res?.ok) setText(null);
        });
      }}
    >
      <input autoFocus aria-label="State name" required maxLength={60} value={text} onChange={(e) => setText(e.target.value)} className="w-56 rounded-md border border-zinc-300 px-2 py-1 text-sm" />
      <button disabled={busy} className="btn btn-sm">
        Save
      </button>
      <button type="button" className="btn-ghost btn-sm" onClick={() => (setText(null), setR(null))}>
        Cancel
      </button>
      {r && !r.ok && <span className="text-xs text-red-600">{r.error}</span>}
    </form>
  );
}

/** Switch off / on, and Delete for a state with no leads. */
export function StateToggle({ id, name, isActive, districts, leads }: { id: number; name: string; isActive: boolean; districts: number; leads: number }) {
  const [busy, start] = useTransition();
  const [r, setR] = useState<StateFormResult>(null);
  return (
    <span className="inline-flex shrink-0 flex-col items-end gap-1">
      <span className="flex gap-1.5">
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          start(async () => {
            if (isActive && !window.confirm("Switch this state off? It disappears from the state picker; its leads and districts are kept.")) return;
            setR(await setStateActiveAction(id, !isActive));
          })
        }
        className="btn-ghost btn-sm"
      >
        {isActive ? "Switch off" : "Switch on"}
      </button>
      <button
        type="button"
        disabled={busy || leads > 0}
        title={leads > 0 ? `It has ${leads.toLocaleString("en-IN")} leads, so it can't be deleted. Switch it off instead.` : undefined}
        onClick={() =>
          start(async () => {
            if (!window.confirm(`Delete ${name}${districts ? ` and its ${districts} districts` : ""}? This can't be undone.`)) return;
            setR(await deleteStateAction(id));
          })
        }
        className="btn-sm rounded-lg border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"
      >
        Delete
      </button>
      </span>
      {r && !r.ok && <span className="max-w-48 text-right text-xs font-normal text-red-600">{r.error}</span>}
    </span>
  );
}

export function AddDistrictsForm({ stateId, stateName }: { stateId: number; stateName: string }) {
  const [r, action, busy] = useActionState(addDistrictsAction, null);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="stateId" value={stateId} />
      <label className="block text-sm">
        Add districts to {stateName}: one per line. Other spellings after a colon.
        <textarea
          name="districts"
          rows={5}
          required
          placeholder={"Ahmedabad\nVadodara: Baroda\nKhandwa: East Nimar, Khandva"}
          className={`${input} font-mono`}
        />
      </label>
      <button disabled={busy} className="btn btn-sm">
        {busy ? "Adding…" : "Add districts"}
      </button>
      <Result r={r} />
    </form>
  );
}

export function DistrictRow({ id, name, aliases, leads }: { id: number; name: string; aliases: string[]; leads: number }) {
  const [busy, start] = useTransition();
  const [edit, setEdit] = useState(false);
  const [text, setText] = useState(aliases.join(", "));
  const [r, setR] = useState<StateFormResult>(null);
  return (
    <tr>
      <td className="whitespace-nowrap px-3 py-2 font-medium">{name}</td>
      <td className="px-3 py-2 text-zinc-600">
        {edit ? (
          <span className="flex items-center gap-2">
            <input value={text} onChange={(e) => setText(e.target.value)} className="w-full rounded-md border border-zinc-300 px-2 py-1 text-sm" />
            <button
              type="button"
              disabled={busy}
              className="btn btn-sm"
              onClick={() =>
                start(async () => {
                  const res = await setAliasesAction(id, text);
                  setR(res);
                  if (res?.ok) setEdit(false);
                })
              }
            >
              Save
            </button>
            <button type="button" className="btn-ghost btn-sm" onClick={() => setEdit(false)}>
              Cancel
            </button>
          </span>
        ) : (
          <button type="button" onClick={() => setEdit(true)} className="text-left hover:text-blue-700" title="Change other spellings">
            {aliases.length ? aliases.join(", ") : <span className="text-zinc-400">+ add spellings</span>}
          </button>
        )}
        {r && !r.ok && <span className="block text-xs text-red-600">{r.error}</span>}
      </td>
      <td className="px-3 py-2 text-right tabular-nums">{leads.toLocaleString("en-IN")}</td>
      <td className="px-3 py-2 text-right">
        {leads === 0 && (
          <button
            type="button"
            disabled={busy}
            className="text-xs text-red-600 hover:underline"
            onClick={() =>
              start(async () => {
                if (!window.confirm(`Remove ${name}?`)) return;
                setR(await deleteDistrictAction(id));
              })
            }
          >
            Remove
          </button>
        )}
      </td>
    </tr>
  );
}
