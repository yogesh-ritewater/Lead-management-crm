"use client";

import { useState, useTransition } from "react";
import { saveDayNote } from "./actions";

/** The telecaller's optional note for the day (reason for fewer calls, field visit…). The manager and admin see it day-wise. */
export function DayNote({ note }: { note: string | null }) {
  const [busy, start] = useTransition();
  const [saved, setSaved] = useState(false);
  return (
    <form
      action={(f) =>
        start(async () => {
          await saveDayNote(String(f.get("note") ?? ""));
          setSaved(true);
        })
      }
      className="flex flex-wrap items-start gap-2 text-sm"
    >
      <label htmlFor="day-note" className="pt-1.5 text-zinc-500">
        Note for today <span className="text-xs">(optional)</span>
      </label>
      <textarea
        id="day-note"
        name="note"
        rows={2}
        defaultValue={note ?? ""}
        onChange={() => setSaved(false)}
        maxLength={1000}
        placeholder="Anything the manager should know: reason for fewer calls, network down 11–1, field visit…"
        className="min-w-64 flex-1 rounded-md border border-zinc-300 px-2 py-1 dark:border-zinc-700 dark:bg-zinc-900"
      />
      <button disabled={busy} className="btn-ghost btn-sm mt-0.5">
        {busy ? "Saving…" : "Save"}
      </button>
      {saved && <span className="pt-1.5 text-green-700">Saved</span>}
    </form>
  );
}
