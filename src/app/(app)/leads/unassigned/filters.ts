import "server-only";
import { and, eq, gte, ne, ilike, isNotNull, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import { leads } from "@/db";
import { sourceGroup } from "@/lib/lead-source";
import { inState } from "@/lib/state";

// The Leads page filters, shared by the page and its Excel export so both show exactly the same leads.

export const STATUSES = [
  "New",
  "In progress",
  "Callback scheduled",
  "Appointment booked",
  "Exported to SolarOps",
  "Not interested",
  "Already installed",
  "Not eligible",
  "Unreachable",
  "Wrong number",
  "Duplicate",
] as const;
type Status = (typeof STATUSES)[number];


export type LeadsSearch = {
  tab?: string;
  q?: string;
  source?: string;
  district?: string;
  batch?: string;
  status?: string;
  owner?: string;
  from?: string;
  to?: string;
  page?: string;
};

const isDay = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);

export async function leadsFilter(sp: LeadsSearch) {
  // Tabs: unassigned leads (default), every lead in the app, and leads whose number couldn't be read.
  const tab = sp.tab === "all" || sp.tab === "nonum" ? sp.tab : "unassigned";
  const page = Math.max(1, Number(sp.page) || 1);
  const districtId = Number(sp.district) || null;
  const batchId = Number(sp.batch) || null;
  const status = STATUSES.includes(sp.status as Status) ? (sp.status as Status) : null;
  const owner = sp.owner === "none" ? "none" : Number(sp.owner) || null;
  const from = isDay(sp.from);
  const to = isDay(sp.to);
  const q = sp.q?.trim() ?? "";

  const st = await inState();
  const unassigned = and(isNull(leads.ownerId), eq(leads.status, "New"), isNotNull(leads.mobile), isNull(leads.repeatOf), st);
  // Leads marked Duplicate (the same person is already a lead with a number) need no number.
  const noNumber = and(isNull(leads.mobile), ne(leads.status, "Duplicate"), st);
  // All leads: every lead that has a number (no-number leads are counted only under Needs a number).
  const everyLead = and(isNotNull(leads.mobile), st)!;
  const base = tab === "nonum" ? noNumber : tab === "all" ? everyLead : unassigned;

  // The same filters on every tab.
  const filters: SQL[] = [];
  // Name search forgives spelling mistakes ("Yogseh" finds "Yogesh"): trigram word similarity (pg_trgm),
  // best matches first. Numbers are matched as part of the mobile or as a lead ID.
  const nameText = sql`lower(coalesce(${leads.consumerName}, '') || ' ' || coalesce(${leads.firstName}, ''))`;
  const words = q.replace(/[^\p{L}\s]/gu, " ").trim().toLowerCase();
  const closeness = words ? sql<number>`word_similarity(${words}, ${nameText})` : null;
  if (q) {
    const digits = q.replace(/\D/g, "");
    const like = `%${q}%`;
    filters.push(
      or(
        ilike(leads.consumerName, like),
        ilike(leads.firstName, like),
        closeness ? sql`${closeness} >= 0.4` : undefined,
        digits.length >= 4 ? ilike(leads.mobile, `%${digits}%`) : undefined,
        digits.length >= 4 ? ilike(leads.mobileRaw, `%${digits}%`) : undefined,
        /^\d{1,9}$/.test(q) ? eq(leads.id, Number(q)) : undefined, // a lead ID (a 10-digit number is a mobile)
        // The sheet's Lead ID: "RS-0397", "rs397" or just "397".
        /^(rs[-\s]?)?\d{1,9}$/i.test(q) ? sql`${leads.sheetLeadId} ~ ${`^RS-0*${Number(digits)}$`}` : undefined,
      )!,
    );
  }
  // Grouped sources: "VL" takes every VL… source; "Unmapped" takes CALLBACK, CSP, WARM and blank ones.
  if (sp.source) filters.push(sql`${sourceGroup} = ${sp.source}`);
  // "Unmapped" = no district we know, or no lead date.
  if (sp.district === "unmapped") filters.push(or(isNull(leads.districtId), isNull(leads.leadDate))!);
  else if (districtId) filters.push(eq(leads.districtId, districtId));
  if (batchId) filters.push(eq(leads.importId, batchId));
  if (status) filters.push(eq(leads.status, status));
  if (owner === "none") filters.push(isNull(leads.ownerId));
  else if (owner) filters.push(eq(leads.ownerId, owner));
  if (from) filters.push(gte(leads.leadDate, from));
  if (to) filters.push(lte(leads.leadDate, to));
  const where = and(base, ...filters);
  const filtered = filters.length > 0;
  return { tab, page, districtId, batchId, status, owner, from, to, q, unassigned, noNumber, everyLead, base, closeness, where, filtered };
}
