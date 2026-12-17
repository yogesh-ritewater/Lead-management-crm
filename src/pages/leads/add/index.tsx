// Admin: add one lead by hand, e.g. one a field executive (FE) brings in, with the appointment the FE fixed.
import { Link, useServerData } from "@/router";
import { Suspense, useActionState, useState } from "react";
import { Alert, PageTitle } from "@/components/ui";
import { PageSkeleton } from "@/components/page-skeleton";
import { addLeadAction } from "./actions";
import { loadAddLeadPage } from "./data";

const TITLE = "Add lead · Rite Solar Lead CRM";
const field = "mt-1 w-full rounded-md border border-zinc-300 px-3 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900";
const label = "block text-sm font-medium text-zinc-700";

export default function AddLeadPage() {
  return (
    <main className="mx-auto w-full max-w-7xl px-6 pb-10">
      <title>{TITLE}</title>
      <PageTitle title="Add a lead" sub="One lead typed in by hand, e.g. from a field executive. Tick the appointment box if the visit is already fixed." />
      <Suspense fallback={<PageSkeleton />}>
        <Body />
      </Suspense>
    </main>
  );
}

function Body() {
  const d = useServerData(loadAddLeadPage);
  const [r, action, busy] = useActionState(addLeadAction, null);
  const [stateId, setStateId] = useState(d.stateId ?? 0);
  const [source, setSource] = useState("FE");
  const [withAppt, setWithAppt] = useState(true);
  const [formKey, setFormKey] = useState(0);
  const [lastOk, setLastOk] = useState<number | null>(null);
  // After a save, empty the form for the next lead (the result stays on screen).
  if (r?.ok && r.leadId !== lastOk) {
    setLastOk(r.leadId);
    setFormKey((k) => k + 1);
  }
  const dists = d.districts.filter((x) => x.stateId === stateId);
  const sources = d.sources.includes(source) ? d.sources : [source, ...d.sources];
  const whoLabel = source === "CP" ? "Channel partner (CP) name" : source === "FE" ? "Field executive (FE) name" : "Employee / referred by";

  return (
    <div className="mt-4 space-y-4">
      {r?.ok && (
        <Alert tone="green">
          Saved as lead{" "}
          <Link href={`/leads/${r.leadId}`} className="font-semibold underline">
            {r.leadId}
          </Link>
          . The form is ready for the next one.
        </Alert>
      )}
      {r && !r.ok && (
        <Alert tone="red">
          {r.error}{" "}
          {r.existingId && (
            <Link href={`/leads/${r.existingId}`} className="font-semibold underline">
              Open lead {r.existingId}
            </Link>
          )}
        </Alert>
      )}

      <form key={formKey} action={action} className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
        <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className={label}>
            Customer name *
            <input name="name" required maxLength={120} className={field} />
          </label>
          <label className={label}>
            Mobile *
            <input name="mobile" required inputMode="numeric" maxLength={14} placeholder="10 digits" className={field} />
          </label>
          <label className={label}>
            State *
            <select name="stateId" value={stateId} onChange={(e) => setStateId(Number(e.target.value))} className={field}>
              {d.states.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className={label}>
            District
            <select name="districtId" key={stateId} defaultValue="" className={field}>
              <option value="">—</option>
              {dists.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
          <label className={`${label} sm:col-span-2`}>
            Address {withAppt && "*"}
            <input name="address" required={withAppt} maxLength={300} className={field} />
          </label>
          <label className={label}>
            Lead source *
            <select name="leadSource" value={source} onChange={(e) => setSource(e.target.value)} className={field}>
              {sources.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label className={label}>
            {whoLabel}
            <input name="sourceEmployee" maxLength={120} className={field} />
          </label>
          <label className={label}>
            Segment {withAppt && "*"}
            <select name="segment" required={withAppt} defaultValue="Residential" className={field}>
              <option value="">—</option>
              {d.segments.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label className={label}>
            Lead date
            <input name="leadDate" type="date" defaultValue={d.today} max={d.today} className={field} />
          </label>
          <label className={label}>
            Units (monthly)
            <input name="units" inputMode="decimal" className={field} />
          </label>
          <label className={label}>
            Bill amount ₹
            <input name="bill" inputMode="decimal" className={field} />
          </label>
          <label className={`${label} sm:col-span-2 lg:col-span-4`}>
            Remarks
            <input name="remarks" maxLength={500} className={field} />
          </label>
        </div>

        <div className="flex flex-wrap items-end gap-x-4 gap-y-2 rounded-lg border border-green-200 bg-green-50/50 px-4 py-3">
          <label className="flex items-center gap-2 self-center text-sm font-medium">
            <input type="checkbox" name="withAppt" checked={withAppt} onChange={(e) => setWithAppt(e.target.checked)} />
            Appointment already fixed
          </label>
          {withAppt && (
            <>
              <label className={`${label} w-48`}>
                Appointment date *
                <input name="apptDate" type="date" required defaultValue={d.today} min={d.today} className={field} />
              </label>
              <label className={`${label} w-48`}>
                Time slot *
                <select name="slot" required defaultValue="" className={field}>
                  <option value="" disabled>
                    Choose…
                  </option>
                  {d.slots.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
            </>
          )}
          <p className="self-center text-xs text-zinc-600 lg:ml-auto lg:max-w-sm">
            {withAppt
              ? 'Saved as "Appointment booked": shows under Appointments → To export and in today\'s booked list.'
              : "Without an appointment the lead goes to Unassigned leads, to be given to a telecaller."}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button disabled={busy} className="btn">
            {busy ? "Saving…" : "Save lead"}
          </button>
          <Link href="/leads" className="btn-ghost">
            Back to leads
          </Link>
        </div>
      </form>
    </div>
  );
}
