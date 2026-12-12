"use server";

import { desc, eq } from "drizzle-orm";
import { db, imports, states, users } from "@/db";
import { requireUser } from "@/lib/dal";
import { syncConfigured } from "@/lib/gsheet/sync";
import { activeStates, currentStateId, inState } from "@/lib/state";

export async function loadImportPage() {
  await requireUser("manager", "admin");
  const [list, current] = await Promise.all([activeStates(), currentStateId()]);
  return { states: list.map((s) => ({ id: s.id, name: s.name })), current };
}

export async function loadRecentImports() {
  await requireUser("manager", "admin");
  const rows = await db
    .select({
      id: imports.id,
      batchNo: imports.batchNo,
      batchDate: imports.batchDate,
      fileName: imports.fileName,
      source: imports.source,
      state: states.name,
      by: users.name,
      at: imports.uploadedAt,
      total: imports.rowsTotal,
      fresh: imports.rowsNew,
      dup: imports.rowsDuplicate,
      invalid: imports.rowsInvalid,
      synced: imports.sheetSyncedAt,
      sheetRows: imports.sheetRows,
    })
    .from(imports)
    .leftJoin(users, eq(users.id, imports.uploadedBy))
    .leftJoin(states, eq(states.id, imports.stateId))
    .where(await inState(imports.stateId))
    .orderBy(desc(imports.id))
    .limit(20);
  return { rows, sync: syncConfigured() };
}
