// Appointments booked on a day by the telecallers, and the same list in the SolarOps tasks template.
import { and, asc, gte, lt, ne, sql } from "drizzle-orm";
import Papa from "papaparse";
import { appointments, db, districts, leads, states } from "@/db";
import { eq } from "drizzle-orm";
import { istDate, istDayEnd, istDayStart } from "@/lib/day";
import { inState } from "@/lib/state";
import { EMPLOYEE_SOURCE, UNMAPPED_SOURCE, sourceGroup, sourceText } from "@/lib/lead-source";

/** Columns of SolarOps' "tasks template" CSV, in its order. */
export const TASK_COLUMNS = [
  "title",
  "description",
  "consumerMobile",
  "engineerCode",
  "dueDate",
  "state",
  "district",
  "leadSource",
  "leadSourceEmployeeName",
  "leadSourceCpName",
  "leadGeneratedByCode",
] as const;

/** Every appointment booked on `day` (IST), in the chosen state, by appointment date then booking time. */
export async function bookedOn(day: string) {
  return bookedBetween(day, day);
}

/** Appointments booked from one IST day to another (inclusive), soonest visit first. */
export async function bookedBetween(from: string, to: string) {
  return db
    .select({
      id: appointments.id,
      leadId: leads.id,
      name: sql<string | null>`coalesce(${leads.consumerName}, ${leads.firstName})`,
      mobile: leads.mobile,
      apptDate: appointments.apptDate,
      slot: appointments.timeSlot,
      address: appointments.address,
      segment: appointments.segment,
      status: appointments.status,
      state: states.name,
      district: districts.name,
      source: sourceText,
      sourceGroup,
      sourceEmployee: leads.sourceEmployee,
      telecaller: sql<string | null>`(select u.name from users u where u.id = ${appointments.bookedBy})`,
      bookedAt: appointments.createdAt,
      remarks: sql<string | null>`(select c.remarks from calls c where c.lead_id = ${leads.id}
        and c.outcome = 'Appointment booked' order by c.called_at desc limit 1)`,
    })
    .from(appointments)
    .innerJoin(leads, eq(leads.id, appointments.leadId))
    .leftJoin(districts, eq(districts.id, leads.districtId))
    .leftJoin(states, eq(states.id, leads.stateId))
    // A visit cancelled since is left out, so SolarOps never gets a task for it.
    .where(and(gte(appointments.createdAt, istDayStart(from)), lt(appointments.createdAt, istDayEnd(to)), ne(appointments.status, "cancelled"), await inState()))
    .orderBy(asc(appointments.apptDate), asc(appointments.createdAt));
}

export type BookedRow = Awaited<ReturnType<typeof bookedOn>>[number];

/** One row of the SolarOps tasks template: what the CRM knows is filled in, the rest stays blank. */
export function taskRow(r: BookedRow): Record<(typeof TASK_COLUMNS)[number], string> {
  const parts = [
    `Appointment ${r.apptDate.split("-").reverse().join("-")} ${r.slot}`,
    r.segment && `Segment: ${r.segment}`,
    r.address && `Address: ${r.address}`,
    r.remarks && `Remarks: ${r.remarks}`,
    `CRM lead #${r.leadId}`,
  ].filter(Boolean);
  const group = r.sourceGroup;
  const byPerson = group === EMPLOYEE_SOURCE || group === "FE";
  return {
    title: r.name?.trim() || r.mobile || `Lead ${r.leadId}`, // just the customer's name
    description: parts.join(" · "),
    consumerMobile: r.mobile ?? "",
    engineerCode: "",
    dueDate: r.apptDate, // YYYY-MM-DD, as in the template
    state: r.state ?? "",
    district: r.district ?? "",
    // The lead's real source, as the Leads page groups it (Inbound, WhatsApp, Raya, Meta Ads, Website…); an
    // employee referral goes as "Employee". Only leads brought in by a person carry a name: the employee / FE in
    // leadSourceEmployeeName, the channel partner in leadSourceCpName. Blank when the source is not known.
    leadSource: group === UNMAPPED_SOURCE ? "" : group === EMPLOYEE_SOURCE ? "Employee" : group,
    leadSourceEmployeeName: byPerson ? (r.sourceEmployee?.trim() ?? "") : "",
    leadSourceCpName: group === "CP" ? (r.sourceEmployee?.trim() ?? "") : "",
    leadGeneratedByCode: "",
  };
}

/** The day's bookings as the SolarOps tasks CSV. */
export async function bookedCsv(day: string, to = day) {
  const rows = await bookedBetween(day, to);
  const csv = Papa.unparse({ fields: [...TASK_COLUMNS], data: rows.map((r) => TASK_COLUMNS.map((c) => taskRow(r)[c])) }, { quotes: true });
  return { fileName: `solarops_tasks_booked_${day}${to !== day ? `_to_${to}` : ""}.csv`, csv, count: rows.length };
}

export const isDay = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && s <= istDate();
