"use client";

import { useState, useTransition } from "react";
import { saveShortfall } from "./actions";

/** Shown while the telecaller is below target: one line for the reason (the manager sees it on the dashboard). */
export function Shortfall({ reason }: { reason: string | null }) {
  const [busy, start] = useTransition();
  const [saved, setSaved] = useState(false);
  return (
    <form
      action={(f) =>
        start(async () => {
          await saveShortfall(String(f.get("reason") ?? ""));
          setSaved(true);
        })
      }
      className="flex flex-wrap items-center gap-2 text-sm"
    >
      <label htmlFor="shortfall" className="text-zinc-500">
        Below target today? Reason:
      </label>
      <input
        id="shortfall"
        name="reason"
        defaultValue={reason ?? ""}
        onChange={() => setSaved(false)}
        maxLength={200}
        placeholder="e.g. network down 11–1"
        className="min-w-64 flex-1 rounded-md border border-zinc-300 px-2 py-1 dark:border-zinc-700 dark:bg-zinc-900"
      />
      <button disabled={busy} className="rounded-md border border-zinc-300 px-3 py-1 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800">
        {busy ? "Saving…" : "Save"}
      </button>
      {saved && <span className="text-green-700">Saved</span>}
    </form>
  );
}
