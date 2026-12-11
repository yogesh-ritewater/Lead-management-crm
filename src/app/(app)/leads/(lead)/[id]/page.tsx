import type { Metadata } from "next";
import Link from "next/link";
import { BackLink, LeadPager } from "@/components/back-link";
import { notFound } from "next/navigation";
import { Alert, n } from "@/components/ui";
import { getLeadDetail } from "@/lib/calls/service";
import { requireUser } from "@/lib/dal";
import { addWorkDays, formatDay, istDate } from "@/lib/day";
import { CallForm, FixNumber, ManagerTools } from "./call-form";
import { Presence } from "./presence";
import { FactsCard } from "./details-form";
import { asc } from "drizzle-orm";
import { db, districts } from "@/db";
import { activeStates } from "@/lib/state";

export const metadata: Metadata = { title: "Lead · Rite Solar Lead CRM" };

// Moving to the next lead waits for it on the current page (no loading screen in between); the loading
// boundary is in ../layout.tsx and only shows when a lead is first opened.
export const instant = false;

type Params = Promise<{ id: string }>;
type SP = Promise<{ from?: string }>;

export default function LeadPage({ params, searchParams }: { params: Params; searchParams: SP }) {
  return (
    <main className="mx-auto w-full max-w-7xl px-6 pb-6">
      {/* Loading boundary: in ../layout.tsx, so moving to the next lead keeps this one on screen. */}
      <Body params={params} searchParams={searchParams} />
    </main>
  );
}

/**
 * The note the sheet migration wrote: "From the Google Sheet: called on … · stage "…" · telecaller … · remarks: "…" · …".
 * Splits out the remarks so they read like a call's remarks.
 */
function sheetNote(v: string | null) {
  const PREFIX = "From the Google Sheet: ";
  if (!v?.startsWith(PREFIX)) return null;
  const body = v.slice(PREFIX.length);
  // Remarks run until the next part the migration writes after them, or the end.
  const m = /(?:^| · )remarks: "([\s\S]*?)"(?= · (?:field expert |lead date "|units "|bill "|follow-up ")|$)/.exec(body);
  const remarks = m?.[1].trim() || null;
  const rest = m ? (body.slice(0, m.index) + body.slice(m.index + m[0].length)).replace(/^ · /, "") : body;
  return { rest, remarks };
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
  const [stateList, districtList] = await Promise.all([
    activeStates(),
    db.select({ id: districts.id, name: districts.name, stateId: districts.stateId }).from(districts).orderBy(asc(districts.name)),
  ]);

  const sheetRemarks = d.history
    .map((h) => (h.kind === "event" ? sheetNote(h.newValue)?.remarks : null))
    .find(Boolean);
  // The call form starts from the lead's latest saved result: the last CRM call, or the Google Sheet's if newer.
  const lastSheet = d.history.findIndex((h) => h.kind === "event" && sheetNote(h.newValue));
  const lastCallAt = d.history.findIndex((h) => h.kind === "call");
  const lastCall = lastCallAt >= 0 ? d.history[lastCallAt] : null;
  const prefill =
    lastSheet >= 0 && (lastCallAt < 0 || lastSheet < lastCallAt) && (L.lastOutcome || sheetRemarks)
      ? { outcome: L.lastOutcome, remarks: sheetRemarks ?? null, reason: null, from: `the Google Sheet${L.sheetCalledOn ? ` (called ${formatDay(L.sheetCalledOn)})` : ""}` }
      : lastCall?.kind === "call"
        ? { outcome: lastCall.outcome, remarks: lastCall.remarks, reason: lastCall.reason, from: `the last call (${when.format(lastCall.at)}${lastCall.by ? ` by ${lastCall.by}` : ""})` }
        : L.lastOutcome
          ? { outcome: L.lastOutcome, remarks: sheetRemarks ?? null, reason: null, from: "the lead's last result" }
          : undefined;

  const facts: [string, React.ReactNode][] = [
    // Shown in Contact details so the telecaller can see and edit it there (user, 11 Dec 2026).
    ["Name", L.consumerName ?? L.firstName ?? <span key="n" className="text-amber-700 dark:text-amber-400">Not known yet</span>],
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
    ["Owner", d.owner ?? "Unassigned"],
    ["Next call", L.nextCallAt ? when.format(L.nextCallAt) : L.sheetRow && ["In progress", "Callback scheduled"].includes(L.status) ? "No date in the sheet yet" : "—"],
    ["Attempts", L.attempts],
    ["Last outcome", L.lastOutcome ?? (L.lastCalledAt ? `Called ${formatDay(istDate(L.lastCalledAt))} (see history)` : "Not called yet")],
    ...(L.sheetRow
      ? [["Google Sheet", `${L.sheetRow >= 1_000_000 ? "Another tab" : `Row ${L.sheetRow}`} · stage "${L.sheetStage ?? ""}"`] as [string, React.ReactNode]]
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
    ["Segment", L.segment ?? "—"],
    ...(sheetRemarks ? [["Sheet remarks", sheetRemarks] as [string, React.ReactNode]] : []),
  ];
  // A telecaller sees only what helps on the call; the file/sheet bookkeeping is for managers and admins.
  // (Status, Batch, WA status and Consumer no. are not shown to anyone: user, 11 Dec 2026.)
  const ADMIN_ONLY = ["In the file", "Owner", "Attempts", "Google Sheet", "Same number as"];
  const shown = me.role === "telecaller" ? facts.filter(([k]) => !ADMIN_ONLY.includes(k)) : facts;

  return (
    <div className="mt-4 space-y-4">
      {me.role === "telecaller" && L.ownerId === me.id && <Presence leadId={L.id} />}
      <div className="flex items-center gap-3 text-sm">
        <BackLink fallback={me.role === "telecaller" ? "/queue" : "/leads/unassigned"} />
        {from === "done" && <span className="fade-up text-green-700">✓ Call saved. Next lead opened.</span>}
        <LeadPager leadId={L.id} />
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
            <p className="text-sm text-zinc-500">Lead ID {L.sheetLeadId ?? L.id}</p>
          </div>

          {d.appointment && (
            <Alert tone="amber">
              Appointment {d.appointment.status}: {formatDay(d.appointment.apptDate, true)}, {d.appointment.timeSlot} ·{" "}
              {d.appointment.segment} · {d.appointment.address}
            </Alert>
          )}

          {/* Details card; "✎ Edit" lets her fix name, state, district, address… in place. */}
          <FactsCard
            key={`${L.id}-${String(L.updatedAt)}`}
            leadId={L.id}
            rows={shown}
            values={{
              name: L.consumerName ?? L.firstName ?? "",
              stateId: L.stateId,
              districtId: L.districtId,
              address: L.address ?? "",
              segment: L.segment ?? "",
              units: L.units == null ? "" : String(Number(L.units)),
              bill: L.billAmount == null ? "" : String(Number(L.billAmount)),
              consumerNo: L.electricityConsumerNo ?? "",
            }}
            missing={[!(L.consumerName ?? L.firstName) && "name", !L.districtId && "district"].filter((x): x is string => !!x)}
            states={stateList}
            districts={districtList}
            segments={d.lists.segment ?? []}
          />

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
                    ) : sheetNote(h.newValue) ? (
                      <>
                        <b>Google Sheet</b> · {sheetNote(h.newValue)!.rest}
                        {sheetNote(h.newValue)!.remarks && (
                          <div className="mt-1 text-zinc-600">“{sheetNote(h.newValue)!.remarks}”</div>
                        )}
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
          <div className="rounded-2xl border border-zinc-100 bg-white shadow-sm p-4 dark:border-zinc-800">
            <CallForm
              leadId={L.id}
              confirmMode={d.confirmMode}
              closed={d.closed}
              address={L.address ?? ""}
              segment={L.segment ?? ""}
              lists={d.lists}
              today={today}
              defaultDates={{ 1: addWorkDays(today, 1), 2: addWorkDays(today, 2) }}
              prefill={prefill}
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
