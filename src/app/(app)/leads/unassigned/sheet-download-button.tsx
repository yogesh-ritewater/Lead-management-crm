"use client";

// A download button that shows it is working: the sheet files take 15–30 s to build on the server,
// and a plain link gives no sign of that until the browser's download starts.
import { useEffect, useState } from "react";

type State = { kind: "idle" } | { kind: "busy"; started: number } | { kind: "done" } | { kind: "error"; message: string };

export function SheetDownloadButton({ href, label, title }: { href: string; label: string; title: string }) {
  const [state, setState] = useState<State>({ kind: "idle" });
  const [now, setNow] = useState(0);

  useEffect(() => {
    if (state.kind !== "busy") return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [state.kind]);

  async function start() {
    if (state.kind === "busy") return;
    const started = Date.now();
    setNow(started);
    setState({ kind: "busy", started });
    try {
      const res = await fetch(href, { cache: "no-store" });
      if (!res.ok) throw new Error((await res.text()) || `Server said ${res.status}`);
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? `${label}.xlsx`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setState({ kind: "done" });
      setTimeout(() => setState((s) => (s.kind === "done" ? { kind: "idle" } : s)), 4000);
    } catch (e) {
      setState({ kind: "error", message: e instanceof Error ? e.message : String(e) });
    }
  }

  const secs = state.kind === "busy" ? Math.max(0, Math.round((now - state.started) / 1000)) : 0;
  return (
    <span className="inline-flex flex-col items-end">
      <button type="button" onClick={start} disabled={state.kind === "busy"} className="btn-ghost shrink-0 disabled:cursor-wait disabled:opacity-80" title={title} aria-busy={state.kind === "busy"}>
        {state.kind === "busy" ? (
          <span className="inline-flex items-center gap-2">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-zinc-200 border-t-brand" aria-hidden />
            Preparing {label}… {secs}s
          </span>
        ) : state.kind === "done" ? (
          <>✓ {label} downloaded</>
        ) : (
          <>⬇ {label}</>
        )}
      </button>
      <span role="status" aria-live="polite" className="mt-1 max-w-56 text-right text-xs">
        {state.kind === "busy" && <span className="text-zinc-500">Building the file from every lead — takes about 20–40 seconds. Keep this page open.</span>}
        {state.kind === "error" && <span className="text-red-600">Download failed: {state.message}. Try again.</span>}
      </span>
    </span>
  );
}
