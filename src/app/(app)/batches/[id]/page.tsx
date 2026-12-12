import { Link, useParams, useServerData } from "@/router";
import { Suspense } from "react";
import { n, pct, tableWrap, tbodyCls, td, th, theadCls } from "@/components/ui";
import { formatDay } from "@/lib/day";
import { ReportForm } from "../forms";
import { PageSkeleton } from "@/components/page-skeleton";
import { loadBatchPage } from "./page.data";

const TITLE = "Batch · Rite Solar Lead CRM";

type Params = { id: string };

export default function BatchPage() {
  const params = useParams<Params>();
  return (
    <main className="mx-auto w-full max-w-7xl px-6 pb-6">
      <title>{TITLE}</title>
      <Suspense fallback={<PageSkeleton />}>
        <Body params={params} />
      </Suspense>
    </main>
  );
}

function Body({ params }: { params: Params }) {
  const { b, today } = useServerData(loadBatchPage, { id: params.id });

  const facts: [string, string][] = [
    ["Platform", b.platform],
    ["District", b.district ?? "—"],
    ["Sent on", b.sentOn ? formatDay(b.sentOn, true) : "—"],
    ["Numbers", n(b.size)],
    ["Tier mix", b.tierMix ?? "—"],
    ["Leads in CRM", `${n(b.leads)} (${pct(b.leads, b.size)})`],
    ["Appointments", `${n(b.appointments)} (${pct(b.appointments, b.leads)} of leads)`],
    ["File", b.fileName ?? "—"],
    ["Recorded by", b.createdBy ?? "—"],
    ["Notes", b.notes ?? "—"],
  ];

  return (
    <div className="mt-4 space-y-6">
      <Link href="/batches" className="text-sm text-zinc-500 hover:underline">
        ← Batches
      </Link>
      <h1 className="text-2xl font-semibold">Batch {b.id}</h1>

      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 rounded-2xl border border-zinc-100 bg-white shadow-sm p-4 text-sm sm:grid-cols-2 dark:border-zinc-800">
        {facts.map(([k, v]) => (
          <div key={k} className="flex gap-3">
            <dt className="w-32 shrink-0 text-zinc-500">{k}</dt>
            <dd className="break-all">{v}</dd>
          </div>
        ))}
      </dl>

      <section className="space-y-3">
        <h2 className="font-semibold">Platform reports</h2>
        <div className="rounded-2xl border border-zinc-100 bg-white shadow-sm p-4 dark:border-zinc-800">
          <ReportForm batchId={b.id} today={today} />
        </div>
        {b.reportList.length > 0 && (
          <div className={tableWrap}>
            <table className="w-full text-sm">
              <thead className={theadCls}>
                <tr>
                  {["Received", "File", "Reached", "Leads reported", "Notes", "Added by"].map((h) => (
                    <th key={h} className={th}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className={tbodyCls}>
                {b.reportList.map((r) => (
                  <tr key={r.id}>
                    <td className={`${td} whitespace-nowrap`}>{formatDay(r.receivedOn)}</td>
                    <td className={td}>{r.fileName ?? "—"}</td>
                    <td className={`${td} tabular-nums`}>{r.reached != null ? n(r.reached) : "—"}</td>
                    <td className={`${td} tabular-nums`}>{r.leadsReported != null ? n(r.leadsReported) : "—"}</td>
                    <td className={td}>{r.notes ?? ""}</td>
                    <td className={td}>{r.by ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
