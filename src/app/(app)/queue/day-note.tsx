"use client";

import { useRef, useState, useTransition } from "react";
import { saveDayNote } from "./actions";

const fmt = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", weekday: "short", timeZone: "UTC" });

/**
 * "Daily report" button: opens a popup with her earlier notes on the left and today's note on the right.
 * The note is optional (reason for fewer calls, field visit…); the manager and admin see it day-wise.
 */
export function DayNote({ note, past }: { note: string | null; past: { day: string; note: string }[] }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, start] = useTransition();
  const [saved, setSaved] = useState<string | null>(null);
  const current = saved ?? note;

  return (
    <>
      <button type="button" className="btn-ghost px-3 text-xs xl:text-sm" onClick={() => ref.current?.showModal()}>
        📝 Daily report{current ? " ✓" : ""}
      </button>
      <dialog
        ref={ref}
        onClick={(e) => e.target === ref.current && ref.current.close()}
        className="m-auto w-[min(56rem,calc(100vw-2rem))] rounded-2xl border border-zinc-200 p-0 shadow-xl backdrop:bg-black/40"
      >
        <div className="flex items-center justify-between border-b border-zinc-100 px-5 py-3">
          <h2 className="text-lg font-semibold">Daily report</h2>
          <button
            type="button"
            onClick={() => ref.current?.close()}
            aria-label="Close"
            className="rounded-md px-2 text-xl text-zinc-500 hover:bg-zinc-100"
          >
            ×
          </button>
        </div>
        <div className="grid gap-0 md:grid-cols-2">
          {/* Earlier days */}
          <div className="max-h-[60vh] overflow-y-auto border-b border-zinc-100 p-5 md:border-b-0 md:border-r">
            <h3 className="mb-3 text-sm font-semibold text-zinc-600">Earlier notes</h3>
            {past.length ? (
              <ul className="space-y-3">
                {past.map((p) => (
                  <li key={p.day} className="rounded-lg bg-zinc-50 px-3 py-2 text-sm">
                    <div className="text-xs font-medium text-zinc-500">{fmt(p.day)}</div>
                    <div className="mt-0.5 whitespace-pre-line">{p.note}</div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-zinc-500">No notes yet.</p>
            )}
          </div>
          {/* Today */}
          <form
            className="flex flex-col gap-3 p-5"
            action={(f) =>
              start(async () => {
                const text = String(f.get("note") ?? "").trim();
                await saveDayNote(text);
                setSaved(text);
                ref.current?.close();
              })
            }
          >
            <label htmlFor="day-note" className="text-sm font-semibold text-zinc-600">
              Today <span className="font-normal text-zinc-400">(optional)</span>
            </label>
            <textarea
              id="day-note"
              name="note"
              rows={8}
              defaultValue={current ?? ""}
              maxLength={1000}
              placeholder="Reason for fewer calls, network down, field visit… anything the manager should know."
              className="w-full flex-1 rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900"
            />
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-ghost" onClick={() => ref.current?.close()}>
                Cancel
              </button>
              <button disabled={busy} className="btn">
                {busy ? "Saving…" : "Save"}
              </button>
            </div>
          </form>
        </div>
      </dialog>
    </>
  );
}
