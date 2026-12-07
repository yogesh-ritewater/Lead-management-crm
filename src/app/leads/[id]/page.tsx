import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AppHeader } from "@/components/app-header";
import { Alert, n } from "@/components/ui";
import { getLeadDetail } from "@/lib/calls/service";
import { requireUser } from "@/lib/dal";
import { addWorkDays, formatDay, istDate } from "@/lib/day";
import { CallForm, FixNumber, ManagerTools, MarkDone } from "./call-form";

export const metadata: Metadata = { title: "Lead · Rite Solar Lead CRM" };

type Params = Promise<{ id: string }>;
type SP = Promise<{ from?: string }>;

export default function LeadPage({ params, searchParams }: { params: Params; searchParams: SP }) {
  return (
    <main className="mx-auto w-full max-w-7xl p-6">
      <Suspense fallback={<div className="h-10" />}>
        <AppHeader />
      </Suspense>
      <Suspense fallback={<p className="mt-6 text-sm text-zinc-500">Loading lead…</p>}>
        <Body params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const when = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

async function Body({ params, searchParams }: { params: Params; searchParams: SP }) {
  const me = await requireUser();
  const id = Number((await params).id);
  const { from } = await searchParams;
  if (!Number.isInteger(id)) notFound();
  const d = await getLeadDetail(id, me);
  if (!d) notFound();
  const L = d.lead;
  const today = istDate();

  const facts: [string, React.ReactNode][] = [
    [
      "Mobile",
      L.mobile ? (
        <a key="m" href={`tel:+91${L.mobile}`} className="font-medium text-blue-600 underline">
          {L.mobile}
        </a>
      ) : (
        <span key="m" className="font-medium text-amber-700 dark:text-amber-400">Needs a valid number</span>
      ),
    ],
    ...(L.mobileRaw ? [["In the file", L.mobileRaw] as [string, React.ReactNode]] : []),
    ...(L.otherMobiles ? [["Other numbers", L.otherMobiles] as [string, React.ReactNode]] : []),
    ["Status", L.status],
    ["Owner", d.owner ?? "Unassigned"],
    ["Next call", L.nextCallAt ? when.format(L.nextCallAt) : L.sheetRow && ["In progress", "Callback scheduled"].includes(L.status) ? "No date in the sheet yet" : "—"],
    ["Attempts", L.attempts],
    ["Last outcome", L.lastOutcome ?? (L.lastCalledAt ? `Called ${formatDay(istDate(L.lastCalledAt))} (see history)` : "Not called yet")],
    ...(L.sheetRow
      ? [["Google Sheet", `Row ${L.sheetRow} · stage "${L.sheetStage ?? ""}"`] as [string, React.ReactNode]]
      : []),
    ...(L.repeatOf
      ? [[
          "Same number as",
          <Link key="r" href={`/leads/${L.repeatOf}`} className="text-blue-600 underline">
            Lead {L.repeatOf} (an earlier sheet row)
          </Link>,
        ] as [string, React.ReactNode]]
      : []),
    ["District", d.district ?? (L.districtRaw ? `${L.districtRaw} (not recognised)` : "—")],
    ["Address", L.address ?? "—"],
    ["Units / Bill", `${L.units ?? "—"} units · ₹${L.billAmount ? n(Number(L.billAmount)) : "—"}`],
    ["Source", L.leadSource ?? "—"],
    ["Lead date", L.leadDate ? formatDay(L.leadDate) : "—"],
    ["Batch", d.batch ? `${d.batch.no} · ${formatDay(d.batch.date)}` : "—"],
    ["Segment", L.segment ?? "—"],
    ["WA status", L.waStatus ?? "—"],
    ["Consumer no.", L.electricityConsumerNo ?? "—"],
  ];

  return (
    <div className="mt-4 space-y-4">
      <div className="flex items-center gap-3 text-sm">
        <Link href={me.role === "telecaller" ? "/queue" : "/leads/unassigned"} className="text-zinc-500 hover:underline">
          ← Back
        </Link>
        {from === "done" && <span className="text-green-700">Previous lead marked as done. Next lead opened.</span>}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          <div>
            <h1 className="text-2xl font-semibold">
              {L.consumerName ?? L.firstName ?? "Unnamed lead"}
              {d.calledToday && (
                <span className="ml-3 rounded bg-green-100 px-2 py-0.5 align-middle text-xs font-medium text-green-800">✓ Called</span>
              )}
            </h1>
            <p className="text-sm text-zinc-500">Lead ID {L.id}</p>
          </div>

          {d.appointment && (
            <Alert tone="amber">
              Appointment {d.appointment.status}: {formatDay(d.appointment.apptDate, true)}, {d.appointment.timeSlot} ·{" "}
              {d.appointment.segment} · {d.appointment.address}
            </Alert>
          )}

          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 rounded-lg border border-zinc-200 p-4 text-sm sm:grid-cols-2 dark:border-zinc-800">
            {facts.map(([k, v]) => (
              <div key={k} className="flex gap-3">
                <dt className="w-28 shrink-0 text-zinc-500">{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>

          <section>
            <h2 className="mb-2 font-semibold">History</h2>
            {d.history.length === 0 ? (
              <p className="text-sm text-zinc-500">Nothing yet.</p>
            ) : (
              <ol className="space-y-2 text-sm">
                {d.history.map((h, i) => (
                  <li key={i} className="rounded-md border border-zinc-100 px-3 py-2 dark:border-zinc-800">
                    <span className="text-zinc-500">{when.format(h.at)}</span> · {h.by ?? "System"} ·{" "}
                    {h.kind === "call" ? (
                      <>
                        <b>Call: {h.outcome}</b>
                        {h.reason && ` (${h.reason})`}
                        {h.next && <span className="text-zinc-500"> · next call {when.format(h.next)}</span>}
                        {h.remarks && <div className="mt-1 text-zinc-600 dark:text-zinc-400">“{h.remarks}”</div>}
                      </>
                    ) : (
                      d.eventLabel(h.type, h.oldValue, h.newValue)
                    )}
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>

        <aside className="space-y-4">
          {(me.role === "telecaller" || L.ownerId === me.id) && (
            <MarkDone leadId={L.id} enabled={d.calledToday} done={d.doneToday} />
          )}
          <div className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
            <CallForm
              leadId={L.id}
              confirmMode={d.confirmMode}
              closed={d.closed}
              address={L.address ?? ""}
              segment={L.segment ?? ""}
              lists={d.lists}
              today={today}
              defaultDates={{ 1: addWorkDays(today, 1), 2: addWorkDays(today, 2) }}
            />
          </div>
          {me.role !== "telecaller" && <FixNumber leadId={L.id} missing={!L.mobile} />}
          {me.role !== "telecaller" && (
            <ManagerTools leadId={L.id} ownerId={L.ownerId} telecallers={d.telecallers} closed={d.closed} />
          )}
        </aside>
      </div>
    </div>
  );
}
