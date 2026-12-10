import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageTitle, tableWrap, tbodyCls, td, th, theadCls } from "@/components/ui";
import { PageSkeleton } from "@/components/page-skeleton";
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
import { asc, eq } from "drizzle-orm";
import { db, users } from "@/db";
import { formatDay, istDate } from "@/lib/day";
import { ExportButton, UpdatedButton } from "./export-button";
import { ScrollTable } from "@/components/scroll-table";

export const metadata: Metadata = { title: "Appointments · Rite Solar Lead CRM" };

type SP = Promise<{ tab?: string; user?: string; from?: string; to?: string }>;

const isDay = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

export default function AppointmentsPage({ searchParams }: { searchParams: SP }) {
  return (
    <main className="mx-auto w-full max-w-7xl px-6 pb-6">
      <Suspense fallback={<PageSkeleton />}>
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
  const sp = await searchParams;
  const raw = sp.tab;
  const tab: ApptTab = APPT_TABS.some((t) => t.key === raw) ? (raw as ApptTab) : "export";
  const tcs = await db.select({ id: users.id, name: users.name }).from(users).where(eq(users.role, "telecaller")).orderBy(asc(users.name));
  const user = tcs.find((t) => t.id === Number(sp.user)) ?? null;
  // Date filter: appointment date from / to. Either box can stay empty.
  const range = { from: isDay(sp.from), to: isDay(sp.to) };
  const filtered = Boolean(user || range.from || range.to);
  const counts = await appointmentCounts(istDate(), user?.id, range);
  // The export button sends every appointment waiting, whatever the filters, so its count ignores them.
  const all = filtered ? await appointmentCounts(istDate()) : counts;
  const href = (t: string) => {
    const p = new URLSearchParams({
      ...(t === "export" ? {} : { tab: t }),
      ...(user ? { user: String(user.id) } : {}),
      ...(range.from ? { from: range.from } : {}),
      ...(range.to ? { to: range.to } : {}),
    });
    return `/appointments${p.size ? `?${p}` : ""}`;
  };

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <PageTitle title="Appointments" />
        <ExportButton waiting={all.export} />
      </div>

      <form method="get" className="mt-5 flex flex-wrap items-center gap-2">
        {tab !== "export" && <input type="hidden" name="tab" value={tab} />}
        <label className="text-sm text-zinc-500" htmlFor="appt-user">
          Telecaller
        </label>
        <select id="appt-user" name="user" defaultValue={user?.id ?? ""} className="field">
          <option value="">Everyone</option>
          {tcs.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <label className="ml-3 text-sm text-zinc-500" htmlFor="appt-from">
          Appointment date
        </label>
        <input id="appt-from" type="date" name="from" defaultValue={range.from ?? ""} className="field" aria-label="From" />
        <span className="text-sm text-zinc-500">to</span>
        <input type="date" name="to" defaultValue={range.to ?? ""} className="field" aria-label="To" />
        <button className="btn">Show</button>
        {filtered && (
          <Link href={tab === "export" ? "/appointments" : `/appointments?tab=${tab}`} className="px-2 text-sm text-zinc-500 hover:underline">
            Clear
          </Link>
        )}
      </form>

      <div className="mt-3 tabs">
        {APPT_TABS.map((t) => (
          <Link
            key={t.key}
            href={href(t.key)}
            className={`tab ${tab === t.key ? "tab-on" : t.key === "changed" && counts.changed ? "text-red-700" : ""}`}
          >
            {t.label} ({counts[t.key]})
          </Link>
        ))}
      </div>

      <div className="mt-4">{tab === "files" ? <ExportFiles /> : <ApptTable rows={await listAppointments(tab, istDate(), user?.id, range)} tab={tab} />}</div>
    </>
  );
}

function ApptTable({ rows, tab }: { rows: ApptRow[]; tab: ApptTab }) {
  if (!rows.length) return <p className="text-sm text-zinc-500">Nothing here.</p>;
  const head = ["Appointment date", "Slot", "Booked on", "Customer", "Mobile", "District", "Segment", "Telecaller", "Status", ""];
  // ScrollTable adds a thin scrollbar above the table, on the right, when the table is wider than the screen.
  return (
    <ScrollTable className={tableWrap}>
      <table className="w-full min-w-[72rem] text-sm">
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
                <td className={`${td} whitespace-nowrap`}>{r.slot || <span className="text-zinc-300">—</span>}</td>
                <td className={`${td} whitespace-nowrap text-zinc-600`}>{r.bookedOn ? formatDay(r.bookedOn) : "—"}</td>
                <td className={td}>
                  <Link href={`/leads/${r.leadId}`} className="text-blue-700 hover:underline dark:text-blue-400">
                    {r.name ?? "Unnamed lead"}
                  </Link>
                </td>
                <td className={`${td} tabular-nums`}>{r.mobile}</td>
                <td className={td}>{r.district ?? "—"}</td>
                <td className={td}>{r.segment}</td>
                <td className={td}>
                  {r.bookedBy ??
                    (r.bookedByOther ? (
                      <span className="whitespace-nowrap">
                        {r.bookedByOther}{" "}
                        <span className="rounded bg-navy/10 px-1.5 py-0.5 text-[11px] font-medium text-navy">
                          {r.bookedByOtherRole === "manager" ? "Manager" : "Admin"}
                        </span>
                      </span>
                    ) : (
                      "—"
                    ))}
                </td>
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
    </ScrollTable>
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
