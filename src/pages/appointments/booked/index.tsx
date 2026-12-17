// Appointments: booked today, or in the last 5 days (by day), with the SolarOps tasks template download.
import { Link, useSearchObject, useServerData } from "@/router";
import { Suspense } from "react";
import { PageTitle, tableWrap, tbodyCls, td, th, theadCls } from "@/components/ui";
import { PageSkeleton } from "@/components/page-skeleton";
import { formatDay } from "@/lib/day";
import { loadBookedPage } from "./data";

const TITLE = "Booked appointments · Rite Solar Lead CRM";

type SP = { tab?: string; day?: string };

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
const short = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" });

function Body({ searchParams }: { searchParams: SP }) {
  const { tab, today, from5, day, days, todayCount, recentCount, rows } = useServerData(loadBookedPage, {
    tab: searchParams.tab,
    day: searchParams.day,
  });
  const recent = tab === "recent";
  const byCaller = [...rows.reduce((m, r) => m.set(r.telecaller ?? "—", (m.get(r.telecaller ?? "—") ?? 0) + 1), new Map<string, number>())];
  // The CSV holds what the table shows: today, one day, or the 5 days.
  const csvFrom = recent ? (day ?? from5) : today;
  const csvTo = recent ? (day ?? today) : today;
  const when = recent ? (day ? `Booked on ${formatDay(day, true)}` : `Booked in the last 5 days (${short(from5)} – ${short(today)})`) : `Booked today, ${formatDay(today, true)}`;

  return (
    <>
      <PageTitle
        title="Appointments"
        sub={
          <>
            {when} · <b className="font-semibold text-blue-600">{rows.length}</b> appointments
            {byCaller.length > 0 && <> · {byCaller.map(([name, c]) => `${name} ${c}`).join(", ")}</>}
          </>
        }
      />

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <div className="tabs">
          <Link href="/appointments/booked" className={`tab ${recent ? "" : "tab-on"}`}>
            Booked today ({todayCount})
          </Link>
          <Link href="/appointments/booked?tab=recent" className={`tab ${recent ? "tab-on" : ""}`}>
            Last 5 days ({recentCount})
          </Link>
        </div>
        <a
          href={`/api/appointments/booked?day=${csvFrom}${csvTo !== csvFrom ? `&to=${csvTo}` : ""}`}
          className={`btn ml-auto ${rows.length ? "" : "pointer-events-none opacity-50"}`}
          title="The list in SolarOps' tasks template (CSV); fields the CRM doesn't have are left blank"
        >
          ⬇ Download for SolarOps (tasks template)
        </a>
      </div>

      {recent && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <Link href="/appointments/booked?tab=recent" className={`tab ${day ? "" : "tab-on"}`}>
            All 5 days ({recentCount})
          </Link>
          {days.map((d) => (
            <Link key={d.day} href={`/appointments/booked?tab=recent&day=${d.day}`} className={`tab ${day === d.day ? "tab-on" : ""}`}>
              {formatDay(d.day)} ({d.n})
            </Link>
          ))}
        </div>
      )}

      <div className={`${tableWrap} mt-4`}>
        <table className="w-full text-sm">
          <thead className={theadCls}>
            <tr>
              {["#", "Lead", "Name", "Mobile", "District", "Appointment", "Slot", "Booked by", recent ? "Booked on" : "Booked at", "Status"].map((h) => (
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
                  {recent ? "No appointments booked on these days." : "No appointments booked today yet."}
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
                <td className={`${td} whitespace-nowrap tabular-nums text-zinc-500`}>
                  {recent && <>{short(r.bookedDay)}, </>}
                  {time.format(new Date(r.bookedAt))}
                </td>
                <td className={`${td} capitalize`}>{r.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
