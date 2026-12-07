import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AppHeader } from "@/components/app-header";
import { PageTitle, tableWrap, tbodyCls, td, th, theadCls } from "@/components/ui";
import {
  APPT_TABS,
  apptLabel,
  appointmentCounts,
  listAppointments,
  listExports,
  type ApptRow,
  type ApptTab,
} from "@/lib/appointments/service";
import { requireUser } from "@/lib/dal";
import { formatDay } from "@/lib/day";
import { ExportButton, UpdatedButton } from "./export-button";

export const metadata: Metadata = { title: "Appointments · Rite Solar Lead CRM" };

type SP = Promise<{ tab?: string }>;

export default function AppointmentsPage({ searchParams }: { searchParams: SP }) {
  return (
    <main className="mx-auto w-full max-w-7xl p-6">
      <Suspense fallback={<div className="h-10" />}>
        <AppHeader />
      </Suspense>
      <Suspense fallback={<p className="mt-6 text-sm text-zinc-500">Loading…</p>}>
        <Body searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const when = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

const BADGE: Record<string, string> = {
  Booked: "bg-blue-100 text-blue-800",
  Confirmed: "bg-green-100 text-green-800",
  Rescheduled: "bg-amber-100 text-amber-800",
  "Exported to SolarOps": "bg-zinc-200 text-zinc-800",
  Cancelled: "bg-red-100 text-red-800",
};

async function Body({ searchParams }: { searchParams: SP }) {
  await requireUser("manager", "admin");
  const raw = (await searchParams).tab;
  const tab: ApptTab = APPT_TABS.some((t) => t.key === raw) ? (raw as ApptTab) : "export";
  const counts = await appointmentCounts();

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <PageTitle title="Appointments" />
        <ExportButton waiting={counts.export} />
      </div>

      <div className="mt-5 flex flex-wrap gap-1 rounded-lg bg-zinc-100 p-1 text-sm dark:bg-zinc-900">
        {APPT_TABS.map((t) => (
          <Link
            key={t.key}
            href={t.key === "export" ? "/appointments" : `/appointments?tab=${t.key}`}
            className={`rounded-md px-3 py-1.5 ${tab === t.key ? "bg-white font-medium shadow-sm dark:bg-zinc-700" : "text-zinc-600 dark:text-zinc-400"} ${t.key === "changed" && counts.changed ? "text-red-700 dark:text-red-400" : ""}`}
          >
            {t.label} ({counts[t.key]})
          </Link>
        ))}
      </div>

      <div className="mt-4">{tab === "files" ? <ExportFiles /> : <ApptTable rows={await listAppointments(tab)} tab={tab} />}</div>
    </>
  );
}

function ApptTable({ rows, tab }: { rows: ApptRow[]; tab: ApptTab }) {
  if (!rows.length) return <p className="text-sm text-zinc-500">Nothing here.</p>;
  const head = ["Date", "Slot", "Customer", "Mobile", "District", "Segment", "Telecaller", "Status", ""];
  return (
    <div className={tableWrap}>
      <table className="w-full text-sm">
        <thead className={theadCls}>
          <tr>
            {head.map((h, i) => (
              <th key={i} className={th}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className={tbodyCls}>
          {rows.map((r) => {
            const label = apptLabel(r);
            return (
              <tr key={r.id}>
                <td className={`${td} whitespace-nowrap`}>{formatDay(r.apptDate, true)}</td>
                <td className={`${td} whitespace-nowrap`}>{r.slot}</td>
                <td className={td}>
                  <Link href={`/leads/${r.leadId}`} className="text-blue-700 hover:underline dark:text-blue-400">
                    {r.name ?? "Unnamed lead"}
                  </Link>
                </td>
                <td className={`${td} tabular-nums`}>{r.mobile}</td>
                <td className={td}>{r.district ?? "—"}</td>
                <td className={td}>{r.segment}</td>
                <td className={td}>{r.bookedBy ?? "—"}</td>
                <td className={td}>
                  <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${BADGE[label]}`}>{label}</span>
                  {r.exportId && label !== "Exported to SolarOps" && (
                    <span className="ml-1 text-xs text-zinc-500">· sent in export {r.exportId}</span>
                  )}
                </td>
                <td className={`${td} whitespace-nowrap text-right`}>
                  {tab === "changed" && r.changedAfterExport && (
                    <span className="flex items-center justify-end gap-2">
                      <span className="text-xs text-red-700">Changed {when.format(r.changedAfterExport)}</span>
                      <UpdatedButton apptId={r.id} />
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

async function ExportFiles() {
  const files = await listExports();
  if (!files.length) return <p className="text-sm text-zinc-500">No exports yet.</p>;
  return (
    <div className={tableWrap}>
      <table className="w-full text-sm">
        <thead className={theadCls}>
          <tr>
            {["Export", "Exported", "By", "Appointments", ""].map((h, i) => (
              <th key={i} className={th}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className={tbodyCls}>
          {files.map((f) => (
            <tr key={f.id}>
              <td className={`${td} tabular-nums`}>{f.id}</td>
              <td className={td}>{when.format(f.at)}</td>
              <td className={td}>{f.by ?? "—"}</td>
              <td className={`${td} tabular-nums`}>{f.rows}</td>
              <td className={`${td} text-right`}>
                <a href={`/appointments/export/${f.id}`} className="text-blue-700 hover:underline dark:text-blue-400">
                  Download again
                </a>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
