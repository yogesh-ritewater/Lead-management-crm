"use client";

import { useActionState, useTransition } from "react";
import { Alert } from "@/components/ui";
import { markDuplicateAction, scheduleAction } from "./actions";

const input = "mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900";

export function ScheduleForm({ owners, today }: { owners: { ownerId: number | null; owner: string | null; n: number }[]; today: string }) {
  const [state, action, busy] = useActionState(scheduleAction, null);
  return (
    <form action={action} className="grid items-end gap-3 rounded-lg border border-zinc-200 p-4 sm:grid-cols-4 dark:border-zinc-800">
      <label className="text-sm">
        Telecaller
        <select name="owner" className={input}>
          {owners.map((o) => (
            <option key={o.ownerId ?? "none"} value={o.ownerId ?? ""}>
              {o.owner ?? "No telecaller"} ({o.n.toLocaleString("en-IN")})
            </option>
          ))}
        </select>
      </label>
      <label className="text-sm">
        First call date
        <input name="start" type="date" required defaultValue={today} min={today} className={input} />
      </label>
      <label className="text-sm">
        Leads per working day
        <input name="perDay" type="number" required min={1} max={1000} defaultValue={50} className={input} />
      </label>
      <button disabled={busy} className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50">
        {busy ? "Setting dates…" : "Give them dates"}
      </button>
      <p className="text-xs text-zinc-500 sm:col-span-4">
        Callbacks go first, then the leads called longest ago. Each gets a next-call date, so many per working day from the date
        you pick, and appears in that telecaller&apos;s calls on that day. Their daily target is 150 calls, new leads included.
      </p>
      {state && (
        <div className="sm:col-span-4">
          {state.ok ? <Alert tone="green">{state.message}</Alert> : <Alert tone="red">{state.error}</Alert>}
        </div>
      )}
    </form>
  );
}

export function MarkDuplicate({ leadId }: { leadId: number }) {
  const [busy, start] = useTransition();
  return (
    <button
      disabled={busy}
      onClick={() => start(() => markDuplicateAction(leadId))}
      className="rounded-md border border-zinc-300 px-2 py-1 text-xs hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
    >
      {busy ? "…" : "Mark as duplicate"}
    </button>
  );
}
