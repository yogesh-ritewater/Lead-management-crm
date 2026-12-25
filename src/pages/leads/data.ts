"use server";

import { asc, desc, eq, sql } from "drizzle-orm";
import { db, districts, imports, leads, users } from "@/db";
import { requireUser } from "@/lib/dal";
import { EMPLOYEE_SOURCE, referrerName, sourceGroup, UNMAPPED_SOURCE } from "@/lib/lead-source";
import { SHEETS } from "@/lib/sheet-export/service";
import { currentStateId, districtOptions, importsOf } from "@/lib/state";
import { leadsFilter, type LeadsSearch } from "./filters";

const PAGE = 100;

export async function loadLeadsPage(sp: LeadsSearch) {
  const me = await requireUser("manager", "admin");
  const { tab, page, status, from, to, unassigned, noNumber, everyLead, base, closeness, where, filtered } = await leadsFilter(sp);

  const [unassignedCount, allCount, noNumberCount, total, rows, sources, dists, batchList, tcs] = await Promise.all([
    db.$count(leads, unassigned),
    db.$count(leads, everyLead),
    db.$count(leads, noNumber),
    db.$count(leads, where),
    db
      .select({
        id: leads.id,
        code: leads.sheetLeadId,
        name: leads.consumerName,
        first: leads.firstName,
        mobile: leads.mobile,
        mobileRaw: leads.mobileRaw,
        district: districts.name,
        districtRaw: leads.districtRaw,
        source: sourceGroup,
        // Employee who referred it / FE who brought it (Employee referral and FE leads only).
        referrer: referrerName,
        leadDate: leads.leadDate,
        units: leads.units,
        bill: leads.billAmount,
        status: leads.status,
        owner: users.name,
      })
      .from(leads)
      .leftJoin(districts, eq(districts.id, leads.districtId))
      .leftJoin(users, eq(users.id, leads.ownerId))
      .where(where)
      .orderBy(...(closeness ? [sql`${closeness} desc`] : []), sql`${leads.leadDate} desc nulls last`, desc(leads.id))
      .limit(PAGE)
      .offset((page - 1) * PAGE),
    // Sorted by the selected column's position: Postgres won't match the repeated CASE expression for DISTINCT.
    db.selectDistinct({ s: sourceGroup }).from(leads).where(base).orderBy(sql`1`),
    districtOptions(),
    db.select({ id: imports.id, no: imports.batchNo }).from(imports).where(importsOf(await currentStateId())).orderBy(desc(imports.id)).limit(200),
    db.select({ id: users.id, name: users.name }).from(users).where(eq(users.role, "telecaller")).orderBy(asc(users.name)),
  ]);

  return {
    canAdd: me.role === "admin",
    tab,
    page,
    status,
    from,
    to,
    closeness: !!closeness,
    filtered,
    unassignedCount,
    allCount,
    noNumberCount,
    total,
    rows,
    sources,
    dists,
    batchList,
    tcs,
    // Constants from server-only modules, for the page in the browser.
    SHEETS,
    EMPLOYEE_SOURCE,
    UNMAPPED_SOURCE,
  };
}
