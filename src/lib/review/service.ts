// "Sheet leads to sort out": leads copied from the Google Sheet as written, which the app can't work on
// until the admin or manager decides something (no next-call date, no visit date, no number, a repeated number).
import "server-only";
import { and, asc, eq, inArray, isNotNull, isNull, ne, sql, type SQL } from "drizzle-orm";
import { db, leadEvents, leads, users } from "@/db";
import type { CurrentUser } from "@/lib/dal";
import { atIst } from "@/lib/calls/rules";
import { addWorkDays } from "@/lib/day";

export class ReviewError extends Error {}

// "leads"."id" written in full: single-table selects leave column names unqualified, which the subquery would misread.
const ACTIVE_APPT = sql`exists (select 1 from appointments a where a.lead_id = "leads"."id"
  and a.status in ('booked', 'confirmed', 'rescheduled', 'exported'))`;

export const GROUPS = {
  nodate: {
    label: "No next-call date",
    help: "Callbacks and called leads the sheet gave no date. They are not in anyone's calls until they get one. Give them dates below.",
    where: and(inArray(leads.status, ["In progress", "Callback scheduled"]), isNull(leads.nextCallAt), isNotNull(leads.mobile), isNull(leads.repeatOf)),
  },
  noappt: {
    label: "Appointment without a date",
    help: "Marked Appointment Fixed in the sheet, but with no visit date. Open the lead and log the call that fixes the date.",
    where: and(eq(leads.status, "Appointment booked"), sql`not ${ACTIVE_APPT}`),
  },
  nonumber: {
    label: "No valid number",
    help: "The mobile in the sheet could not be read. Open the lead and type the right number under Fix the number.",
    where: isNull(leads.mobile),
  },
  repeat: {
    label: "Same number as an earlier row",
    help: "The sheet has this number on an earlier row too. Each row is kept as its own lead. Check both, then mark the extra one as a duplicate.",
    where: and(isNotNull(leads.repeatOf), ne(leads.status, "Duplicate")),
  },
  nodistrict: {
    label: "District not recognised",
    help: "The district spelling matched no district. It is shown as written.",
    where: and(isNull(leads.districtId), isNotNull(leads.districtRaw)),
  },
} satisfies Record<string, { label: string; help: string; where: SQL | undefined }>;
export type Group = keyof typeof GROUPS;
export const isGroup = (g: string | undefined): g is Group => !!g && g in GROUPS;

export async function groupCounts() {
  const keys = Object.keys(GROUPS) as Group[];
  const counts = await Promise.all(keys.map((k) => db.$count(leads, GROUPS[k].where)));
  return keys.map((k, i) => ({ key: k, label: GROUPS[k].label, n: counts[i] }));
}

export async function groupList(g: Group, page: number, size = 100) {
  return db
    .select({
      id: leads.id,
      row: leads.sheetRow,
      name: sql<string | null>`coalesce(${leads.consumerName}, ${leads.firstName})`,
      mobile: leads.mobile,
      mobileRaw: leads.mobileRaw,
      stage: leads.sheetStage,
      status: leads.status,
      owner: users.name,
      lastCalledAt: leads.lastCalledAt,
      districtRaw: leads.districtRaw,
      firstId: leads.repeatOf,
      firstRow: sql<number | null>`(select f.sheet_row from leads f where f.id = "leads"."repeat_of")`,
      firstStatus: sql<string | null>`(select f.status from leads f where f.id = "leads"."repeat_of")`,
    })
    .from(leads)
    .leftJoin(users, eq(users.id, leads.ownerId))
    .where(GROUPS[g].where)
    .orderBy(asc(leads.sheetRow), asc(leads.id))
    .limit(size)
    .offset((page - 1) * size);
}

/** "No next-call date" leads per telecaller, for the scheduling form. */
export async function noDateByOwner() {
  return db
    .select({ ownerId: leads.ownerId, owner: users.name, n: sql<number>`count(*)`.mapWith(Number) })
    .from(leads)
    .leftJoin(users, eq(users.id, leads.ownerId))
    .where(GROUPS.nodate.where)
    .groupBy(leads.ownerId, users.name)
    .orderBy(asc(users.name));
}

/**
 * The admin's own choice: give one telecaller's dateless leads next-call dates, so many per working day
 * from a start date. Callbacks first, then the longest-waiting. Only touches leads that still have no date.
 */
export async function scheduleNoDate(ownerId: number | null, start: string, perDay: number, me: CurrentUser) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) throw new ReviewError("Pick a start date.");
  if (!Number.isInteger(perDay) || perDay < 1 || perDay > 1000) throw new ReviewError("Leads per day must be between 1 and 1000.");
  return db.transaction(async (tx) => {
    const list = await tx
      .select({ id: leads.id })
      .from(leads)
      .where(and(GROUPS.nodate.where, ownerId ? eq(leads.ownerId, ownerId) : isNull(leads.ownerId)))
      .orderBy(sql`${leads.status} = 'Callback scheduled' desc`, sql`${leads.lastCalledAt} asc nulls first`, asc(leads.id))
      .for("update");
    let day = addWorkDays(start, 0);
    for (let i = 0; i < list.length; i += perDay) {
      const ids = list.slice(i, i + perDay).map((x) => x.id);
      await tx.update(leads).set({ nextCallAt: atIst(day) }).where(inArray(leads.id, ids));
      await tx.insert(leadEvents).values(
        ids.map((leadId) => ({ leadId, userId: me.id, type: "edited" as const, newValue: `Next call set to ${day.split("-").reverse().join("-")} (the sheet had no date)` })),
      );
      day = addWorkDays(day, 1);
    }
    return { leads: list.length, days: Math.ceil(list.length / perDay) };
  });
}

/** A repeated sheet row the admin checked: closed as Duplicate, still linked to the first lead. */
export async function markRepeatDuplicate(leadId: number, me: CurrentUser) {
  const [L] = await db.select({ status: leads.status, repeatOf: leads.repeatOf }).from(leads).where(eq(leads.id, leadId));
  if (!L?.repeatOf || L.status === "Duplicate") return;
  await db.update(leads).set({ status: "Duplicate", nextCallAt: null }).where(eq(leads.id, leadId));
  await db.insert(leadEvents).values({ leadId, userId: me.id, type: "status_changed", oldValue: L.status, newValue: "Duplicate" });
}
