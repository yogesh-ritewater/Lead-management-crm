"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alert } from "@/components/ui";
import { exportForSolarOps, markSolarOpsUpdated } from "./actions";

export function ExportButton({ waiting }: { waiting: number }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<{ tone: "green" | "red"; text: string } | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        disabled={busy || waiting === 0}
        onClick={() =>
          start(async () => {
            const r = await exportForSolarOps();
            if (!r.ok) return setMsg({ tone: "red", text: r.error });
            const a = document.createElement("a"); // starts the file download; the page stays
            a.href = `/appointments/export/${r.exportId}`;
            a.download = "";
            a.click();
            setMsg({ tone: "green", text: `Export ${r.exportId} downloaded. Those appointments are now marked Exported.` });
            router.refresh();
          })
        }
        className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
      >
        {busy ? "Exporting…" : `Export for SolarOps (${waiting})`}
      </button>
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
    </div>
  );
}

export function UpdatedButton({ apptId }: { apptId: number }) {
  const [busy, start] = useTransition();
  return (
    <button
      disabled={busy}
      onClick={() => start(() => markSolarOpsUpdated(apptId))}
      className="rounded-md border border-zinc-300 px-2 py-1 text-xs hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
    >
      Updated in SolarOps
    </button>
  );
}
