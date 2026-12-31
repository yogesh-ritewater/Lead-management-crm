// Database schema for the Rite Solar Lead CRM.
// Follows spec v2 section 6 (eleven tables) plus leads.done_on / done_by from section 4.4.
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  date,
  index,
  integer,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

// ---------- Enums (fixed lists from spec section 5) ----------

export const roleEnum = pgEnum("role", ["admin", "manager", "telecaller"]);

export const leadStatusEnum = pgEnum("lead_status", [
  // open
  "New",
  "In progress",
  "Callback scheduled",
  "Appointment booked",
  // handed over
  "Exported to SolarOps",
  // closed
  "Not interested",
  "Already installed",
  "Not eligible",
  "Unreachable",
  "Wrong number",
  "Duplicate",
]);

/** Statuses that must always have a next call date (spec section 6, database rules). */
export const OPEN_STATUSES_NEEDING_NEXT_CALL = ["New", "In progress", "Callback scheduled"] as const;

export const callOutcomeEnum = pgEnum("call_outcome", [
  "No answer",
  "Busy",
  "Switched off",
  "Call back later",
  "Interested",
  "Appointment booked",
  "Not interested",
  "Already installed",
  "Not eligible",
  "Wrong number",
  // appointment confirmation calls
  "Confirmed",
  "Rescheduled",
  "Cancelled",
]);

export const appointmentStatusEnum = pgEnum("appointment_status", [
  "booked",
  "confirmed",
  "rescheduled",
  "exported",
  "cancelled",
]);

export const leadEventTypeEnum = pgEnum("lead_event_type", [
  "created",
  "assigned",
  "status_changed",
  "reopened",
  "edited",
  "marked_done",
  "reappeared", // same mobile came in again through an import
]);

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

// ---------- Tables ----------

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  role: roleEnum("role").notNull(),
  phone: text("phone"),
  isActive: boolean("is_active").notNull().default(true),
  canAssign: boolean("can_assign").notNull().default(true), // Calling Managers only: false = VO (view only): can't assign, add or import leads
  dailyTarget: integer("daily_target").notNull().default(150),
  preferredSource: text("preferred_source"), // Assign today gives this lead source first (a source group name, see PREFERRED_SOURCES); null = none
  oldCalls: boolean("old_calls").notNull().default(false), // Telecallers: the On/Off switch on Assign today: false = given new leads there, true = given old leads on Recall old leads
  passwordHash: text("password_hash"), // bcrypt; null = cannot log in yet
  ...timestamps,
});

/** A state the business works in. Every district and every lead belongs to one. Admin adds more from Admin → States. */
export const states = pgTable("states", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  code: text("code").notNull().unique(), // short label, e.g. "MH"
  isActive: boolean("is_active").notNull().default(true),
});

export const districts = pgTable(
  "districts",
  {
    id: serial("id").primaryKey(),
    stateId: integer("state_id")
      .notNull()
      .references(() => states.id),
    name: text("name").notNull(),
    zone: text("zone"),
    aliases: text("aliases")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    masterContacts: integer("master_contacts"), // contacts in the master consumer data, entered by admin (spec 4.6)
  },
  // The same district name may exist in two states (e.g. Aurangabad in Maharashtra and in Bihar).
  (t) => [uniqueIndex("districts_state_name_uq").on(t.stateId, t.name)],
);

export const imports = pgTable("imports", {
  id: serial("id").primaryKey(),
  // Every import is one batch: number made by the app, e.g. "B-07122026-01" = first import on 07/12/2026.
  batchNo: text("batch_no").notNull().unique(),
  batchDate: date("batch_date").notNull(), // IST day of the import
  fileName: text("file_name").notNull(),
  source: text("source"),
  stateId: integer("state_id").references(() => states.id), // the state the file's leads went into; null = All states (each row named its own)
  uploadedBy: integer("uploaded_by").references(() => users.id),
  uploadedAt: timestamp("uploaded_at", { withTimezone: true }).notNull().defaultNow(),
  rowsTotal: integer("rows_total").notNull().default(0),
  rowsNew: integer("rows_new").notNull().default(0),
  rowsDuplicate: integer("rows_duplicate").notNull().default(0),
  rowsInvalid: integer("rows_invalid").notNull().default(0),
  // Google Sheet sync: the batch's new leads appended to "RS Maha Leads" (spec: the sheet keeps every lead).
  sheetSyncStartedAt: timestamp("sheet_sync_started_at", { withTimezone: true }), // claimed by a running sync
  sheetSyncedAt: timestamp("sheet_synced_at", { withTimezone: true }), // done; null = not in the sheet yet
  sheetRows: text("sheet_rows"), // e.g. "22301–22532", or why it failed
});

export const batches = pgTable("batches", {
  id: serial("id").primaryKey(),
  districtId: integer("district_id").references(() => districts.id),
  platform: text("platform").notNull(), // Raya / VL / Interakt
  size: integer("size").notNull().default(0),
  tierMix: text("tier_mix"),
  sentOn: date("sent_on"),
  fileName: text("file_name"),
  notes: text("notes"),
  createdBy: integer("created_by").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** A report received from the platform (Raya / VL / Interakt) for one batch (spec 4.6). */
export const batchReports = pgTable("batch_reports", {
  id: serial("id").primaryKey(),
  batchId: integer("batch_id")
    .notNull()
    .references(() => batches.id, { onDelete: "cascade" }),
  receivedOn: date("received_on").notNull(),
  fileName: text("file_name"),
  reached: integer("reached"), // contacts the platform reached
  leadsReported: integer("leads_reported"), // leads the platform says it produced
  notes: text("notes"),
  addedBy: integer("added_by").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const batchContacts = pgTable(
  "batch_contacts",
  {
    batchId: integer("batch_id")
      .notNull()
      .references(() => batches.id, { onDelete: "cascade" }),
    mobile: text("mobile").notNull(),
    consumerName: text("consumer_name"),
    units: numeric("units"),
    billAmt: numeric("bill_amt"),
  },
  (t) => [primaryKey({ columns: [t.batchId, t.mobile] }), index("batch_contacts_mobile_idx").on(t.mobile)],
);

export const leads = pgTable(
  "leads",
  {
    id: serial("id").primaryKey(), // shown as Lead ID
    mobile: text("mobile"), // 10 digits, unique; null = the number in the file could not be read (needs fixing)
    mobileRaw: text("mobile_raw"), // the number as written in the file, when it was not a clean 10-digit mobile
    otherMobiles: text("other_mobiles"), // more numbers found in the same cell, e.g. "98xxxxxxxx / 97xxxxxxxx"
    consumerName: text("consumer_name"),
    firstName: text("first_name"),
    electricityConsumerNo: text("electricity_consumer_no"),
    // The state the lead belongs to. Kept on the lead itself, as a lead may have no district yet.
    stateId: integer("state_id")
      .notNull()
      .references(() => states.id),
    districtId: integer("district_id").references(() => districts.id),
    districtRaw: text("district_raw"), // spelling from the file when it matched no district (admin review)
    address: text("address"),
    units: numeric("units"),
    billAmount: numeric("bill_amount"),
    leadSource: text("lead_source"),
    sourceEmployee: text("source_employee"), // Employee referral: the employee who referred it (SolarOps "Lead Source Employee")
    leadDate: date("lead_date"),
    waStatus: text("wa_status"),
    priority: text("priority"),
    segment: text("segment"),
    status: leadStatusEnum("status").notNull().default("New"),
    ownerId: integer("owner_id").references(() => users.id), // null = unassigned
    assignedAt: timestamp("assigned_at", { withTimezone: true }),
    nextCallAt: timestamp("next_call_at", { withTimezone: true }),
    attempts: integer("attempts").notNull().default(0),
    lastOutcome: callOutcomeEnum("last_outcome"),
    lastCalledAt: timestamp("last_called_at", { withTimezone: true }),
    doneOn: date("done_on"), // "Mark as done" (spec 4.4)
    doneBy: integer("done_by").references(() => users.id),
    importId: integer("import_id").references(() => imports.id),
    batchId: integer("batch_id").references(() => batches.id),
    // Google Sheet migration: copied as written, nothing invented.
    sheetRow: integer("sheet_row"), // row number in "RS Maha Leads"
    // The sheet's own Lead ID ("RS-0397"). A lead without one gets the next number (highest RS- number + 1).
    sheetLeadId: text("sheet_lead_id").default(sql`('RS-' || nextval('lead_code_seq'))`),
    sheetStage: text("sheet_stage"), // the stage exactly as written in the sheet
    // A later sheet row with the same number, kept as its own lead and linked to the first one.
    repeatOf: integer("repeat_of").references((): AnyPgColumn => leads.id),
    // The call recorded in the sheet ("Called on" date and telecaller). The sheet keeps one call per lead.
    // Stored apart from last_called_at so calls made later in the app don't hide it from the dashboard.
    sheetCalledOn: date("sheet_called_on"),
    sheetCallerId: integer("sheet_caller_id").references(() => users.id),
    ...timestamps,
  },
  (t) => [
    // One lead per number; repeated sheet rows (repeat_of set) are the only exception.
    uniqueIndex("leads_mobile_uq").on(t.mobile).where(sql`${t.repeatOf} IS NULL`),
    uniqueIndex("leads_sheet_row_uq").on(t.sheetRow),
    uniqueIndex("leads_sheet_lead_id_uq").on(t.sheetLeadId),
    index("leads_queue_idx").on(t.ownerId, t.status, t.nextCallAt),
    index("leads_status_date_idx").on(t.status, t.leadDate),
    index("leads_district_idx").on(t.districtId),
    index("leads_state_status_idx").on(t.stateId, t.status),
    index("leads_source_idx").on(t.leadSource),
    index("leads_batch_idx").on(t.batchId),
    index("leads_repeat_of_idx").on(t.repeatOf),
    index("leads_sheet_called_idx").on(t.sheetCalledOn, t.sheetCallerId),
    index("leads_created_idx").on(t.createdAt),
    check("leads_mobile_10_digits", sql`${t.mobile} IS NULL OR ${t.mobile} ~ '^[6-9][0-9]{9}$'`),
    // Every open lead must have a next call date (the core fix for missed callbacks).
    // Only leads copied from the Google Sheet may lack one: the sheet had no date, and they are
    // listed on the Dashboard under "Sheet leads to sort out" until the admin gives them one.
    check(
      "leads_open_needs_next_call",
      sql`${t.status} NOT IN ('New', 'In progress', 'Callback scheduled') OR ${t.nextCallAt} IS NOT NULL OR ${t.sheetRow} IS NOT NULL`,
    ),
  ],
);

export const calls = pgTable(
  "calls",
  {
    id: serial("id").primaryKey(),
    leadId: integer("lead_id")
      .notNull()
      .references(() => leads.id),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id),
    calledAt: timestamp("called_at", { withTimezone: true }).notNull().defaultNow(),
    outcome: callOutcomeEnum("outcome").notNull(),
    reason: text("reason"),
    remarks: text("remarks"),
    nextCallAt: timestamp("next_call_at", { withTimezone: true }),
  },
  (t) => [
    index("calls_lead_called_idx").on(t.leadId, t.calledAt),
    index("calls_user_called_idx").on(t.userId, t.calledAt),
  ],
);

/** One "Export for SolarOps" file. Downloading it again (re-export) gives the same rows. */
export const solaropsExports = pgTable("solarops_exports", {
  id: serial("id").primaryKey(),
  exportedBy: integer("exported_by")
    .notNull()
    .references(() => users.id),
  exportedAt: timestamp("exported_at", { withTimezone: true }).notNull().defaultNow(),
  rows: integer("rows").notNull().default(0),
});

export const appointments = pgTable(
  "appointments",
  {
    id: serial("id").primaryKey(),
    leadId: integer("lead_id")
      .notNull()
      .references(() => leads.id),
    bookedBy: integer("booked_by")
      .notNull()
      .references(() => users.id),
    apptDate: date("appt_date").notNull(),
    timeSlot: text("time_slot").notNull(),
    address: text("address").notNull(),
    segment: text("segment").notNull(),
    status: appointmentStatusEnum("status").notNull().default("booked"),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }), // "Confirmed" on the day-before call
    exportedAt: timestamp("exported_at", { withTimezone: true }),
    exportId: integer("export_id").references(() => solaropsExports.id),
    // Rescheduled or cancelled after it was sent to SolarOps: the coordinator must update SolarOps (spec 4.5).
    changedAfterExport: timestamp("changed_after_export", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index("appointments_date_status_idx").on(t.apptDate, t.status), index("appointments_lead_idx").on(t.leadId)],
);

export const leadEvents = pgTable(
  "lead_events",
  {
    id: serial("id").primaryKey(),
    leadId: integer("lead_id")
      .notNull()
      .references(() => leads.id),
    userId: integer("user_id").references(() => users.id), // null = system / nightly job
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    type: leadEventTypeEnum("type").notNull(),
    oldValue: text("old_value"),
    newValue: text("new_value"),
  },
  (t) => [index("lead_events_lead_idx").on(t.leadId, t.at), index("lead_events_type_at_idx").on(t.type, t.at)],
);

export const lookupValues = pgTable(
  "lookup_values",
  {
    id: serial("id").primaryKey(),
    list: text("list").notNull(), // e.g. outcome_reason_not_interested, lead_source, segment
    value: text("value").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
  },
  (t) => [uniqueIndex("lookup_values_list_value_uq").on(t.list, t.value)],
);

export const dailyStats = pgTable(
  "daily_stats",
  {
    userId: integer("user_id")
      .notNull()
      .references(() => users.id),
    date: date("date").notNull(),
    target: integer("target").notNull(),
    onLeave: boolean("on_leave").notNull().default(false),
    callsMade: integer("calls_made").notNull().default(0),
    connected: integer("connected").notNull().default(0),
    appointments: integer("appointments").notNull().default(0),
    shortfallReason: text("shortfall_reason"),
  },
  (t) => [primaryKey({ columns: [t.userId, t.date] })],
);

/**
 * The lead each telecaller has open on her lead page right now (one row per telecaller).
 * Her page reports it every 30 seconds; Assign today shows it. lead_id null = no lead open.
 */
export const callerPresence = pgTable("caller_presence", {
  userId: integer("user_id")
    .primaryKey()
    .references(() => users.id),
  leadId: integer("lead_id").references(() => leads.id),
  since: timestamp("since", { withTimezone: true }).notNull().defaultNow(), // when she opened this lead
  seenAt: timestamp("seen_at", { withTimezone: true }).notNull().defaultNow(), // last report from her page
});

/**
 * The districts each telecaller covers (the team is organised by district). Assign today gives her new leads
 * from these districts first; leads with no district, or from a district nobody working today covers, are shared
 * equally. A district may have more than one telecaller.
 */
export const telecallerDistricts = pgTable(
  "telecaller_districts",
  {
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    districtId: integer("district_id")
      .notNull()
      .references(() => districts.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.userId, t.districtId] }), index("telecaller_districts_district_idx").on(t.districtId)],
);
