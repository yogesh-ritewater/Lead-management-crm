// Appointments list and the SolarOps export (spec 4.5, file format 7D).
import { andState, inState } from "@/lib/state";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte, ne, sql } from "drizzle-orm";
import Papa from "papaparse";
import { sourceText } from "@/lib/lead-source";
import { appointments, db, districts, leadEvents, leads, solaropsExports, users } from "@/db";
import { istDate } from "@/lib/day";

/** Not yet sent to SolarOps and still going ahead. */
const TO_EXPORT = and(inArray(appointments.status, ["booked", "confirmed", "rescheduled"]), isNull(appointments.exportedAt));

export const APPT_TABS = [
  { key: "export", label: "To export" },
  { key: "upcoming", label: "Upcoming" },
  { key: "changed", label: "Changed after export" },
  { key: "files", label: "Export files" },
] as const;
export type ApptTab = (typeof APPT_TABS)[number]["key"];

export type ApptRow = Awaited<ReturnType<typeof listAppointments>>[number];

/** Booked, Confirmed, Rescheduled, Exported to SolarOps or Cancelled. */
export function apptLabel(a: { status: string; exportedAt: Date | null; confirmedAt: Date | null }) {
  if (a.status === "cancelled") return "Cancelled";
  if (a.status === "rescheduled") return "Rescheduled";
  if (a.exportedAt) return "Exported to SolarOps";
  if (a.status === "confirmed" || a.confirmedAt) return "Confirmed";
  return "Booked";
}

// The telecaller who booked it. Appointments copied from the sheet with no telecaller are stored as booked by
// the admin (the column can't be empty); those show no name rather than the admin as a telecaller.
const booker = sql<string | null>`(select u.name from users u where u.id = ${appointments.bookedBy} and u.role = 'telecaller')`;
const leadName = sql<string | null>`coalesce(${leads.consumerName}, ${leads.firstName})`;

/** Telecaller filter on Appointments: only appointments she booked. */
const byBooker = (userId?: number | null) => (userId ? eq(appointments.bookedBy, userId) : undefined);

/** Date filter on Appointments: appointment date from / to (YYYY-MM-DD, either may be left out). */
export type ApptRange = { from?: string | null; to?: string | null };
const inRange = (r?: ApptRange) =>
  and(r?.from ? gte(appointments.apptDate, r.from) : undefined, r?.to ? lte(appointments.apptDate, r.to) : undefined);

export async function listAppointments(tab: ApptTab, today = istDate(), bookedBy?: number | null, range?: ApptRange) {
  const tabWhere =
    tab === "export"
      ? TO_EXPORT
      : tab === "changed"
        ? isNotNull(appointments.changedAfterExport)
        : and(gte(appointments.apptDate, today), ne(appointments.status, "cancelled"));
  const where = and(tabWhere, byBooker(bookedBy), inRange(range), await inState());
  return db
    .select({
      id: appointments.id,
      leadId: leads.id,
      apptDate: appointments.apptDate,
      slot: appointments.timeSlot,
      status: appointments.status,
      exportedAt: appointments.exportedAt,
      exportId: appointments.exportId,
      confirmedAt: appointments.confirmedAt,
      changedAfterExport: appointments.changedAfterExport,
      name: leadName,
      mobile: leads.mobile,
      district: districts.name,
      segment: appointments.segment,
      bookedBy: booker,
      // Who it's stored as booked by when that isn't a telecaller (sheet appointments with no telecaller
      // are stored as booked by the admin), with their role, so the page can show them with a badge.
      bookedByOther: sql<string | null>`(select u.name from users u where u.id = ${appointments.bookedBy} and u.role <> 'telecaller')`,
      bookedByOtherRole: sql<"admin" | "manager" | null>`(select u.role::text from users u where u.id = ${appointments.bookedBy} and u.role <> 'telecaller')`,
      // The day it was booked: the app call that booked it, else the sheet's "Date of Calling", else when it was saved.
      bookedOn: sql<string>`coalesce(
        (select max((c.called_at at time zone 'Asia/Kolkata')::date) from calls c
          where c.lead_id = ${leads.id} and c.outcome = 'Appointment booked' and c.called_at <= ${appointments.createdAt} + interval '1 minute'),
        ${leads.sheetCalledOn},
        (${appointments.createdAt} at time zone 'Asia/Kolkata')::date)::text`,
    })
    .from(appointments)
    .innerJoin(leads, eq(leads.id, appointments.leadId))
    .leftJoin(districts, eq(districts.id, leads.districtId))
    .where(where)
    .orderBy(
      tab === "changed" ? desc(appointments.changedAfterExport) : asc(appointments.apptDate),
      asc(appointments.timeSlot),
    )
    .limit(1000);
}

export async function appointmentCounts(today = istDate(), bookedBy?: number | null, range?: ApptRange) {
  const [r] = await db
    .select({
      export: sql<number>`count(*) filter (where ${TO_EXPORT})`.mapWith(Number),
      upcoming: sql<number>`count(*) filter (where ${appointments.apptDate} >= ${today} and ${appointments.status} <> 'cancelled')`.mapWith(
        Number,
      ),
      changed: sql<number>`count(*) filter (where ${appointments.changedAfterExport} is not null)`.mapWith(Number),
    })
    .from(appointments)
    .innerJoin(leads, eq(leads.id, appointments.leadId))
    .where(and(byBooker(bookedBy), inRange(range), await inState()));
  const [f] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(solaropsExports);
  return { ...r, files: f.n };
}

export async function listExports() {
  return db
    .select({ id: solaropsExports.id, at: solaropsExports.exportedAt, rows: solaropsExports.rows, by: users.name })
    .from(solaropsExports)
    .leftJoin(users, eq(users.id, solaropsExports.exportedBy))
    .orderBy(desc(solaropsExports.id))
    .limit(200);
}

class NothingToExport extends Error {}

/**
 * Marks every booked, not-yet-exported appointment as exported, in one new export file.
 * Rows locked by an export running at the same moment are skipped, so each appointment is exported exactly once.
 * Returns the export id, or null when there was nothing to export.
 */
/** Exports the chosen state's appointments (all states when none is chosen). */
export async function createExport(userId: number): Promise<number | null> {
  const st = await andState("l");
  try {
    return await db.transaction(async (tx) => {
      const [exp] = await tx.insert(solaropsExports).values({ exportedBy: userId }).returning({ id: solaropsExports.id });
      const done = await tx.execute<{ id: number; lead_id: number }>(sql`
        update appointments set status = 'exported', exported_at = now(), export_id = ${exp.id}, updated_at = now()
        where id in (
          select a.id from appointments a join leads l on l.id = a.lead_id
          where a.status in ('booked', 'confirmed', 'rescheduled') and a.exported_at is null ${st}
          for update of a skip locked
        )
        returning id, lead_id`);
      if (!done.rows.length) throw new NothingToExport();

      await tx.update(solaropsExports).set({ rows: done.rows.length }).where(eq(solaropsExports.id, exp.id));
      const moved = await tx
        .update(leads)
        .set({ status: "Exported to SolarOps" })
        .where(and(inArray(leads.id, done.rows.map((r) => Number(r.lead_id))), eq(leads.status, "Appointment booked")))
        .returning({ id: leads.id });
      if (moved.length)
        await tx.insert(leadEvents).values(
          moved.map((l) => ({
            leadId: l.id,
            userId,
            type: "status_changed" as const,
            oldValue: "Appointment booked",
            newValue: "Exported to SolarOps",
          })),
        );
      return exp.id;
    });
  } catch (e) {
    if (e instanceof NothingToExport) return null;
    throw e;
  }
}

const dmy = (iso: string) => iso.split("-").reverse().join("-");

export const EXPORT_COLUMNS = [
  "Lead ID",
  "Appointment Date",
  "Time Slot",
  "Customer Name",
  "Mobile",
  "Address",
  "District",
  "Segment",
  "Units",
  "Bill Amount",
  "Lead Source",
  "Telecaller",
  "Booked On",
  "Remarks",
];

/** The CSV for one export (spec 7D). The same id always gives the same rows, so downloading it again is the re-export. */
export async function exportCsv(exportId: number): Promise<{ fileName: string; csv: string } | null> {
  const [exp] = await db.select().from(solaropsExports).where(eq(solaropsExports.id, exportId));
  if (!exp) return null;
  const rows = await db
    .select({
      leadId: leads.id,
      apptDate: appointments.apptDate,
      slot: appointments.timeSlot,
      name: leadName,
      mobile: leads.mobile,
      address: appointments.address,
      district: districts.name,
      segment: appointments.segment,
      units: leads.units,
      bill: leads.billAmount,
      source: sourceText,
      telecaller: booker,
      bookedOn: appointments.createdAt,
      remarks: sql<string | null>`(select c.remarks from calls c where c.lead_id = ${leads.id}
        and c.outcome in ('Appointment booked', 'Rescheduled') order by c.called_at desc limit 1)`,
    })
    .from(appointments)
    .innerJoin(leads, eq(leads.id, appointments.leadId))
    .leftJoin(districts, eq(districts.id, leads.districtId))
    .where(eq(appointments.exportId, exportId))
    .orderBy(asc(appointments.apptDate), asc(appointments.timeSlot), asc(leads.id));

  const csv = Papa.unparse({
    fields: EXPORT_COLUMNS,
    data: rows.map((r) => [
      r.leadId,
      dmy(r.apptDate),
      r.slot,
      r.name ?? "",
      r.mobile,
      r.address,
      r.district ?? "",
      r.segment,
      r.units ?? "",
      r.bill ?? "",
      r.source ?? "",
      r.telecaller ?? "",
      dmy(istDate(r.bookedOn)),
      r.remarks ?? "",
    ]),
  });
  const day = istDate(exp.exportedAt).replaceAll("-", "");
  // The BOM makes Excel open the file as UTF-8 (names with ₹ or Marathi letters).
  return { fileName: `SolarOps_Appointments_${day}_Export${exp.id}.csv`, csv: "﻿" + csv };
}

/** The coordinator has updated SolarOps for an appointment changed after export. */
export async function clearChanged(apptId: number) {
  await db.update(appointments).set({ changedAfterExport: null }).where(eq(appointments.id, apptId));
}
