import { useState, useTransition } from "react";
import { listContext } from "@/components/back-link";
import { Alert } from "@/components/ui";
import { CALL_OUTCOMES, CONFIRM_OUTCOMES, type Outcome } from "@/lib/calls/rules";
import { useRouter } from "@/router";
import { deleteLeadAction, reassignAction, reopenAction, saveCallAction, setMobileAction, type SaveState } from "./actions";

const input =
  "mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900";

export function CallForm(props: {
  leadId: number;
  confirmMode: boolean;
  closed: boolean;
  address: string;
  segment: string;
  lists: Record<string, string[]>;
  firstApptDate: string; // earliest and suggested appointment day: tomorrow, Sunday included
  defaultDates: Record<number, string>; // working days ahead → date
  today: string;
  /** The result already written for this lead (in the Google Sheet), filled in so it only needs saving. */
  prefill?: { outcome: string | null; remarks: string | null; reason: string | null; from: string };
}) {
  const rules = props.confirmMode ? CONFIRM_OUTCOMES : CALL_OUTCOMES;
  const pre = rules.find((r) => r.outcome === props.prefill?.outcome)?.outcome ?? "";
  const [outcome, setOutcome] = useState<Outcome | "">(pre);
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
      }, listContext(props.leadId));
      if (!res) return; // saved and moved on to the next lead (the server redirected)
      setState(res);
      if (res.ok) setOutcome("");
    });

  return (
    <form action={submit} className="space-y-4">
      <h2 className="font-semibold">{props.confirmMode ? "Confirm tomorrow's appointment" : "Log this call"}</h2>
      {props.prefill && (pre || props.prefill.remarks) && (
        <p className="rounded-md bg-sky-50 px-3 py-2 text-xs text-sky-800">
          Filled in from {props.prefill.from}. Check it and save.
        </p>
      )}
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
            <input name="apptDate" type="date" required min={props.firstApptDate} defaultValue={props.firstApptDate} className={input} />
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
          <select name="reason" required className={input} defaultValue={(props.lists[rule.reasonList ?? ""] ?? []).includes(props.prefill?.reason ?? "") ? props.prefill!.reason! : ""}>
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
        <textarea name="remarks" rows={2} className={input} defaultValue={props.prefill?.remarks ?? ""} />
      </label>

      {state && !state.ok && <Alert tone="red">{state.error}</Alert>}
      {state?.ok && <Alert tone="green">{state.message}</Alert>}

      {/* Small motion: presses in on click, arrow nudges right on hover, spinner while saving.
          motion-safe: skipped for people who turned animations off in their system settings. */}
      <button
        disabled={busy || !outcome}
        className="btn group w-full motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.97] motion-safe:hover:shadow-md"
      >
        {busy ? (
          <>
            <span className="size-4 rounded-full border-2 border-white/40 border-t-white motion-safe:animate-spin" aria-hidden />
            Saving…
          </>
        ) : (
          <>
            Save &amp; next lead
            <span aria-hidden className="motion-safe:transition-transform motion-safe:duration-200 motion-safe:group-enabled:group-hover:translate-x-1">
              →
            </span>
          </>
        )}
      </button>
    </form>
  );
}

export function ManagerTools({
  leadId,
  ownerId,
  telecallers,
  closed,
  canAssign,
}: {
  leadId: number;
  ownerId: number | null;
  telecallers: { id: number; name: string }[];
  closed: boolean;
  /** false: the owner is shown but can't be changed (the server refuses too). */
  canAssign: boolean;
}) {
  const [busy, start] = useTransition();
  const router = useRouter();
  return (
    <div className="space-y-3 rounded-2xl border border-zinc-100 bg-white shadow-sm p-4 text-sm dark:border-zinc-800">
      <label className="block">
        Owner
        <select
          disabled={busy || !canAssign}
          title={canAssign ? undefined : "Your access does not include assigning leads"}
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
          className="btn-ghost w-full"
        >
          Reopen lead (back to Unassigned)
        </button>
      )}
      <button
        disabled={busy}
        onClick={() => {
          if (!window.confirm(`Delete lead ${leadId} for good?\n\nIts calls, appointments and history are deleted too. This cannot be undone.`)) return;
          start(async () => {
            await deleteLeadAction(leadId);
            if (window.history.length > 1) router.back();
            else router.replace("/leads/unassigned");
            router.refresh();
          });
        }}
        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-red-200 bg-white px-4 py-2 text-sm font-medium text-red-700 shadow-sm transition-colors hover:border-red-300 hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:bg-zinc-900 dark:text-red-400"
      >
        {busy ? "Working…" : "Delete lead"}
      </button>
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
      <button disabled={busy} className="btn w-full">
        {busy ? "Saving…" : "Save number"}
      </button>
      {state && !state.ok && <Alert tone="red">{state.error}</Alert>}
      {state?.ok && <Alert tone="green">{state.message}</Alert>}
    </form>
  );
}
