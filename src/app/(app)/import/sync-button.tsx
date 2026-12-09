"use client";

import { useState, useTransition } from "react";
import { syncToSheet } from "./actions";

/** "Add to sheet" for one batch, or every batch not yet in the Google Sheet. */
export function SyncButton({ importId, label = "Add to sheet" }: { importId: number | "all"; label?: string }) {
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          start(async () => {
            const failed = (await syncToSheet(importId)).filter((r) => !r.ok);
            setError(failed.length ? failed.map((r) => (r.ok ? "" : `${r.batchNo}: ${r.error}`)).join(" · ") : null);
          })
        }
        className="rounded-md border border-zinc-300 px-2 py-1 text-xs font-medium hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
      >
        {busy ? "Adding…" : label}
      </button>
      {error && <span className="max-w-xs whitespace-normal text-xs text-red-600">{error}</span>}
    </span>
  );
}
