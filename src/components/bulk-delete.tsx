"use client";

// Bulk delete on manager/admin lead lists. Each row has a <RowCheck>; the <BulkDeleteBar> above the table
// counts the ticked boxes on this page, ticks or clears them all, and deletes the ticked leads after a confirm.
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteLeadsAction } from "@/app/(app)/leads/(lead)/[id]/actions";

const SEL = 'input[type="checkbox"][data-bulk-lead]';
const boxes = () => [...document.querySelectorAll<HTMLInputElement>(SEL)];

export function RowCheck({ id }: { id: number }) {
  return <input type="checkbox" data-bulk-lead={id} aria-label={`Select lead ${id}`} className="h-4 w-4 cursor-pointer accent-blue-600" />;
}

export function BulkDeleteBar() {
  const router = useRouter();
  const [picked, setPicked] = useState(0);
  const [onPage, setOnPage] = useState(0);
  const [busy, start] = useTransition();
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    const count = () => {
      const all = boxes();
      setOnPage(all.length);
      setPicked(all.filter((b) => b.checked).length);
    };
    count();
    document.addEventListener("change", count);
    // The list re-renders after a delete or a page change: count again.
    const watch = new MutationObserver(count);
    watch.observe(document.body, { childList: true, subtree: true });
    return () => {
      document.removeEventListener("change", count);
      watch.disconnect();
    };
  }, []);

  const tickAll = (on: boolean) => {
    for (const b of boxes()) b.checked = on;
    setPicked(on ? boxes().length : 0);
  };

  const remove = () => {
    const ids = boxes()
      .filter((b) => b.checked)
      .map((b) => Number(b.dataset.bulkLead));
    if (!ids.length) return;
    if (!window.confirm(`Delete ${ids.length} ${ids.length === 1 ? "lead" : "leads"} for good?\n\nTheir calls, appointments and history are deleted too. This cannot be undone.`)) return;
    start(async () => {
      const done = await deleteLeadsAction(ids);
      tickAll(false);
      setNote(`${done} ${done === 1 ? "lead" : "leads"} deleted.`);
      router.refresh();
    });
  };

  if (!onPage) return null;
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <label className="flex cursor-pointer items-center gap-2 text-zinc-600 dark:text-zinc-400">
        <input
          type="checkbox"
          checked={picked > 0 && picked === onPage}
          onChange={(e) => tickAll(e.target.checked)}
          className="h-4 w-4 cursor-pointer accent-blue-600"
        />
        Select all on this page
      </label>
      <button
        type="button"
        disabled={busy || picked === 0}
        onClick={remove}
        className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-sm font-medium text-red-700 shadow-sm transition-colors hover:border-red-300 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-red-900 dark:bg-zinc-900 dark:text-red-400"
      >
        {busy ? "Deleting…" : `Delete selected${picked ? ` (${picked})` : ""}`}
      </button>
      {note && !busy && <span className="text-zinc-500">{note}</span>}
    </div>
  );
}
