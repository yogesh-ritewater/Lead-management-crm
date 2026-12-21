// One lead typed in by the admin or Calling Manager (typically from a field executive), optionally with the appointment the FE fixed.
import { eq } from "drizzle-orm";
import { appointments, db, districts, leadEvents, leads, states } from "@/db";
import type { CurrentUser } from "@/lib/dal";
import { istDate } from "@/lib/day";
import { MOBILE_RE, normalizeMobile } from "@/lib/import/normalize";

export type AddLeadInput = {
  mobile: string;
  name: string;
  stateId: number;
  districtId?: number | null;
  address?: string;
  leadSource: string;
  sourceEmployee?: string; // FE / employee / CP who gave the lead
  segment?: string;
  units?: string;
  bill?: string;
  leadDate?: string;
  remarks?: string;
  appointment?: { date: string; slot: string; address?: string; segment: string } | null;
};

export type AddLeadResult = { ok: true; leadId: number } | { ok: false; error: string; existingId?: number };

/** A real calendar day as YYYY-MM-DD (so 2026-02-30 is refused). */
const isDay = (s?: string) =>
  !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const num = (s?: string) => {
  const v = (s ?? "").replace(/[,₹\s]/g, "");
  return v === "" ? null : Number.isFinite(Number(v)) && Number(v) >= 0 ? v : NaN;
};

export async function addLead(input: AddLeadInput, me: CurrentUser): Promise<AddLeadResult> {
  const mobile = normalizeMobile(input.mobile);
  if (!MOBILE_RE.test(mobile)) return { ok: false, error: "Enter a 10-digit mobile number starting with 6, 7, 8 or 9." };
  const name = input.name?.trim();
  if (!name) return { ok: false, error: "Enter the customer's name." };
  if (!input.leadSource?.trim()) return { ok: false, error: "Choose the lead source." };
  const units = num(input.units);
  const bill = num(input.bill);
  if (Number.isNaN(units) || Number.isNaN(bill)) return { ok: false, error: "Units and bill must be numbers." };
  if (input.leadDate && !isDay(input.leadDate)) return { ok: false, error: "The lead date is not a valid date." };
  if (input.leadDate && input.leadDate > istDate()) return { ok: false, error: "The lead date can't be in the future." };

  const [st] = await db.select({ id: states.id }).from(states).where(eq(states.id, Number(input.stateId)));
  if (!st) return { ok: false, error: "Choose the state." };
  let districtId: number | null = null;
  if (input.districtId) {
    const [d] = await db.select({ id: districts.id, stateId: districts.stateId }).from(districts).where(eq(districts.id, Number(input.districtId)));
    if (!d || d.stateId !== st.id) return { ok: false, error: "The district is not in the chosen state." };
    districtId = d.id;
  }

  const appt = input.appointment;
  if (appt) {
    if (!isDay(appt.date)) return { ok: false, error: "Choose the appointment date." };
    if (appt.date < istDate()) return { ok: false, error: "The appointment date has passed. Choose today or a later day." };
    if (!appt.slot) return { ok: false, error: "Choose the appointment time slot." };
    if (!appt.segment) return { ok: false, error: "Choose the segment for the appointment." };
    if (!(appt.address?.trim() || input.address?.trim())) return { ok: false, error: "Enter the address for the appointment." };
  }

  const [dup] = await db.select({ id: leads.id }).from(leads).where(eq(leads.mobile, mobile)).limit(1);
  if (dup) return { ok: false, error: `This number is already in the CRM as lead ${dup.id}.`, existingId: dup.id };

  const segment = appt?.segment || input.segment || null;
  const address = input.address?.trim() || appt?.address?.trim() || null;
  const remarks = input.remarks?.trim();
  const by = input.sourceEmployee?.trim() || null;

  let leadId: number;
  try {
  leadId = await db.transaction(async (tx) => {
    const [L] = await tx
      .insert(leads)
      .values({
        mobile,
        consumerName: name,
        stateId: st.id,
        districtId,
        address,
        units: units as string | null,
        billAmount: bill as string | null,
        leadSource: input.leadSource.trim(),
        sourceEmployee: by,
        leadDate: input.leadDate || istDate(),
        segment,
        // With a fixed appointment the lead goes straight to Appointments (To export); otherwise it waits in
        // Unassigned like any new lead (a new lead needs a next call date: now).
        status: appt ? "Appointment booked" : "New",
        nextCallAt: appt ? null : new Date(),
      })
      .returning({ id: leads.id });
    await tx.insert(leadEvents).values({
      leadId: L.id,
      userId: me.id,
      type: "created",
      newValue: [`Added by hand (${input.leadSource.trim()}${by ? `: ${by}` : ""})`, remarks && `remarks: "${remarks}"`].filter(Boolean).join(" · "),
    });
    if (appt) {
      await tx.insert(appointments).values({
        leadId: L.id,
        bookedBy: me.id,
        apptDate: appt.date,
        timeSlot: appt.slot,
        address: appt.address?.trim() || input.address!.trim(),
        segment: appt.segment,
      });
      await tx.insert(leadEvents).values({
        leadId: L.id,
        userId: me.id,
        type: "status_changed",
        oldValue: "New",
        newValue: "Appointment booked",
      });
    }
    return L.id;
  });
  } catch (e) {
    // Two quick submits of the same number: the second hits the unique mobile index.
    if ((e as { code?: string; cause?: { code?: string } }).code === "23505" || (e as { cause?: { code?: string } }).cause?.code === "23505") {
      const [d] = await db.select({ id: leads.id }).from(leads).where(eq(leads.mobile, mobile)).limit(1);
      return { ok: false, error: `This number is already in the CRM${d ? ` as lead ${d.id}` : ""}.`, existingId: d?.id };
    }
    throw e;
  }
  return { ok: true, leadId };
}
