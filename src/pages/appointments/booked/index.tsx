// Appointments the telecallers booked on a day (today by default), with the SolarOps tasks template download.
import { Link, useSearchObject, useServerData } from "@/router";
import { Suspense } from "react";
import { PageTitle, tableWrap, tbodyCls, td, th, theadCls } from "@/components/ui";
import { PageSkeleton } from "@/components/page-skeleton";
import { formatDay } from "@/lib/day";
import { loadBookedPage } from "./data";
import { APPT_TABS } from "../tabs";

const TITLE = "Booked appointments · Rite Solar Lead CRM";

type SP = { day?: string };

export default function BookedPage() {
  const searchParams = useSearchObject<SP>();
  return (
    <main className="mx-auto w-full max-w-7xl px-6 pb-6">
      <title>{TITLE}</title>
      <Suspense fallback={<PageSkeleton />}>
        <Body searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const time = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });

function Body({ searchParams }: { searchParams: SP }) {
  const { today, day, rows, counts, booked } = useServerData(loadBookedPage, { day: searchParams.day });
  const isToday = day === today;
  const byCaller = [...rows.reduce((m, r) => m.set(r.telecaller ?? "—", (m.get(r.telecaller ?? "—") ?? 0) + 1), new Map<string, number>())];

  return (
    <>
      <PageTitle
        title="Appointments"
        sub={
          <>
            Booked on {formatDay(day, true)} · <b className="font-semibold text-blue-600">{rows.length}</b> appointments
            {byCaller.length > 0 && <> · {byCaller.map(([name, c]) => `${name} ${c}`).join(", ")}</>}
          </>
        }
      />

      <div className="mt-4 tabs">
        {APPT_TABS.map((t) => (
          <Link key={t.key} href={t.key === "export" ? "/appointments" : `/appointments?tab=${t.key}`} className={`tab ${t.key === "changed" && counts.changed ? "text-red-700" : ""}`}>
            {t.label} ({counts[t.key]})
          </Link>
        ))}
        <Link href="/appointments/booked" className="tab tab-on">
          Booked today ({booked})
        </Link>
      </div>

      <div className="mt-4 flex flex-wrap items-end gap-3">
        <form method="get" className="flex items-end gap-2 text-sm">
          <label>
            <span className="mb-0.5 block text-xs text-zinc-600">Booked on</span>
            <input type="date" name="day" defaultValue={day} max={today} className="rounded-md border border-zinc-300 px-2 py-1.5 text-sm" />
          </label>
          <button className="btn-ghost">Show</button>
          {!isToday && (
            <Link href="/appointments/booked" className="self-center text-sm text-zinc-500 hover:underline">
              Today
            </Link>
          )}
        </form>
        <a
          href={`/api/appointments/booked?day=${day}`}
          className={`btn ml-auto ${rows.length ? "" : "pointer-events-none opacity-50"}`}
          title="The list in SolarOps' tasks template (CSV); fields the CRM doesn't have are left blank"
        >
          ⬇ Download for SolarOps (tasks template)
        </a>
      </div>

      <div className={`${tableWrap} mt-4`}>
        <table className="w-full text-sm">
          <thead className={theadCls}>
            <tr>
              {["#", "Lead", "Name", "Mobile", "District", "Appointment", "Slot", "Booked by", "Booked at", "Status"].map((h) => (
                <th key={h} className={th}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className={tbodyCls}>
            {rows.length === 0 && (
              <tr>
                <td colSpan={10} className="px-3 py-8 text-center text-zinc-500">
                  No appointments booked {isToday ? "today yet" : "on this day"}.
                </td>
              </tr>
            )}
            {rows.map((r, i) => (
              <tr key={r.id} className="hover:bg-blue-50/40">
                <td className={`${td} text-zinc-400`}>{i + 1}</td>
                <td className={td}>
                  <Link href={`/leads/${r.leadId}`} className="text-blue-700 hover:underline">
                    {r.leadId}
                  </Link>
                </td>
                <td className={td}>{r.name ?? "—"}</td>
                <td className={`${td} tabular-nums`}>{r.mobile}</td>
                <td className={td}>{r.district ?? <span className="text-amber-700">No district</span>}</td>
                <td className={`${td} font-medium`}>{formatDay(r.apptDate)}</td>
                <td className={td}>{r.slot}</td>
                <td className={td}>{r.telecaller ?? "—"}</td>
                <td className={`${td} tabular-nums text-zinc-500`}>{time.format(new Date(r.bookedAt))}</td>
                <td className={`${td} capitalize`}>{r.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
