"use client";

import { useState, useTransition } from "react";
import { Alert } from "@/components/ui";
import { CALL_OUTCOMES, CONFIRM_OUTCOMES, type Outcome } from "@/lib/calls/rules";
import { markDoneAction, reassignAction, reopenAction, saveCallAction, setMobileAction, type SaveState } from "./actions";

const input =
  "mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900";

export function CallForm(props: {
  leadId: number;
  confirmMode: boolean;
  closed: boolean;
  address: string;
  segment: string;
  lists: Record<string, string[]>;
  defaultDates: Record<number, string>; // working days ahead → date
  today: string;
}) {
  const rules = props.confirmMode ? CONFIRM_OUTCOMES : CALL_OUTCOMES;
  const [outcome, setOutcome] = useState<Outcome | "">("");
  const [state, setState] = useState<SaveState | null>(null);
  const [busy, start] = useTransition();
  const rule = rules.find((r) => r.outcome === outcome);

  if (props.closed)
    return <p className="text-sm text-zinc-500">This lead is closed. Only a manager can reopen it.</p>;

  const submit = (form: FormData) =>
    start(async () => {
      if (!outcome) return setState({ ok: false, error: "Pick an outcome." });
      const g = (k: string) => (form.get(k) as string | null) ?? undefined;
      const res = await saveCallAction({
        leadId: props.leadId,
        outcome,
        date: g("date"),
        time: g("time"),
        apptDate: g("apptDate"),
        slot: g("slot"),
        address: g("address"),
        segment: g("segment"),
        reason: g("reason"),
        installer: g("installer"),
        remarks: g("remarks"),
      });
      setState(res);
      if (res.ok) setOutcome("");
    });

  return (
    <form action={submit} className="space-y-4">
      <h2 className="font-semibold">{props.confirmMode ? "Confirm tomorrow's appointment" : "Log this call"}</h2>
      <fieldset className="grid gap-1.5">
        <legend className="mb-1 text-sm font-medium">Outcome</legend>
        {rules.map((r) => (
          <label key={r.outcome} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="outcome"
              value={r.outcome}
              checked={outcome === r.outcome}
              onChange={() => {
                setOutcome(r.outcome);
                setState(null);
              }}
            />
            {r.label}
          </label>
        ))}
      </fieldset>

      {rule?.need === "date" && (
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm">
            Next call date *
            <input
              name="date"
              type="date"
              required
              min={props.today}
              defaultValue={props.defaultDates[rule.defaultDays ?? 1]}
              className={input}
            />
          </label>
          <label className="text-sm">
            Time (optional)
            <input name="time" type="time" className={input} />
          </label>
        </div>
      )}

      {rule?.need === "appointment" && (
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm">
            Appointment date *
            <input name="apptDate" type="date" required min={props.defaultDates[1]} defaultValue={props.defaultDates[1]} className={input} />
          </label>
          <label className="text-sm">
            Time slot *
            <select name="slot" required className={input} defaultValue="">
              <option value="" disabled>
                Choose…
              </option>
              {(props.lists.time_slot ?? []).map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label className="col-span-2 text-sm">
            Address *
            <input name="address" required defaultValue={props.address} className={input} />
          </label>
          <label className="text-sm">
            Segment *
            <select name="segment" required className={input} defaultValue={props.segment}>
              <option value="" disabled>
                Choose…
              </option>
              {(props.lists.segment ?? []).map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
        </div>
      )}

      {rule?.need === "reason" && (
        <label className="block text-sm">
          Reason *
          <select name="reason" required className={input} defaultValue="">
            <option value="" disabled>
              Choose…
            </option>
            {(props.lists[rule.reasonList ?? ""] ?? []).map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
      )}

      {rule?.need === "installer" && (
        <label className="block text-sm">
          Installer (optional)
          <input name="installer" placeholder="e.g. Tata, Waaree, Adani" className={input} />
        </label>
      )}

      <label className="block text-sm">
        Remarks
        <textarea name="remarks" rows={2} className={input} />
      </label>

      {state && !state.ok && <Alert tone="red">{state.error}</Alert>}
      {state?.ok && <Alert tone="green">{state.message}</Alert>}

      <button
        disabled={busy || !outcome}
        className="w-full rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
      >
        {busy ? "Saving…" : "Save"}
      </button>
    </form>
  );
}

export function MarkDone({ leadId, enabled, done }: { leadId: number; enabled: boolean; done: boolean }) {
  const [busy, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
      <button
        disabled={!enabled || done || busy}
        onClick={() =>
          start(async () => {
            const r = await markDoneAction(leadId);
            if (r && !r.ok) setErr(r.error);
          })
        }
        className="w-full rounded-md bg-green-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-700 disabled:bg-zinc-300 disabled:text-zinc-600 dark:disabled:bg-zinc-700 dark:disabled:text-zinc-400"
      >
        {done ? "✓ Marked as done today" : busy ? "Opening next lead…" : "Mark as done"}
      </button>
      {!enabled && !done && <p className="mt-2 text-center text-xs text-zinc-500">Save the call outcome first</p>}
      {err && <p className="mt-2 text-center text-xs text-red-600">{err}</p>}
    </div>
  );
}

export function ManagerTools({
  leadId,
  ownerId,
  telecallers,
  closed,
}: {
  leadId: number;
  ownerId: number | null;
  telecallers: { id: number; name: string }[];
  closed: boolean;
}) {
  const [busy, start] = useTransition();
  return (
    <div className="space-y-3 rounded-lg border border-zinc-200 p-4 text-sm dark:border-zinc-800">
      <label className="block">
        Owner
        <select
          disabled={busy}
          defaultValue={ownerId ?? ""}
          onChange={(e) => start(() => reassignAction(leadId, e.target.value ? Number(e.target.value) : null))}
          className={input}
        >
          <option value="">Unassigned</option>
          {telecallers.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      {closed && (
        <button
          disabled={busy}
          onClick={() => start(() => reopenAction(leadId))}
          className="w-full rounded-md border border-zinc-300 px-3 py-2 dark:border-zinc-700"
        >
          Reopen lead (back to Unassigned)
        </button>
      )}
    </div>
  );
}

/** Manager/admin: type the right number for a lead whose number could not be read, or correct a wrong one. */
export function FixNumber({ leadId, missing }: { leadId: number; missing: boolean }) {
  const [state, setState] = useState<SaveState | null>(null);
  const [busy, start] = useTransition();
  const [open, setOpen] = useState(missing);
  if (!open)
    return (
      <button onClick={() => setOpen(true)} className="text-sm text-zinc-500 underline">
        Change the mobile number
      </button>
    );
  return (
    <form
      action={(f) => start(async () => setState(await setMobileAction(leadId, String(f.get("mobile") ?? ""))))}
      className="space-y-2 rounded-lg border border-amber-300 bg-amber-50/50 p-4 text-sm dark:border-amber-800 dark:bg-amber-950/20"
    >
      <label className="block font-medium">
        {missing ? "Fix the number" : "Change the mobile number"}
        <input name="mobile" inputMode="numeric" required placeholder="10-digit mobile" className={input} />
      </label>
      <button disabled={busy} className="w-full rounded-md bg-zinc-900 px-3 py-2 text-white disabled:opacity-50 dark:bg-white dark:text-zinc-900">
        {busy ? "Saving…" : "Save number"}
      </button>
      {state && !state.ok && <Alert tone="red">{state.error}</Alert>}
      {state?.ok && <Alert tone="green">{state.message}</Alert>}
    </form>
  );
}
