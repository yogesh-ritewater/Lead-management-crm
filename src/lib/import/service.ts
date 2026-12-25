// Lead import: check a file against the database (preview) and save only new leads (spec 4.1).
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, districts, imports, leadEvents, leads, states, users } from "@/db";
import { nextBatch } from "./batch";
import { districtKey, parseAmount, parseDate, readLeadSource, readMobile, text } from "./normalize";
import { ImportFileError, readLeadFile, type FileKind } from "./read-file";

/** Closed statuses that reopen when the number comes in again (spec 4.1: closed as "No answer" or lost). */
const REOPEN_STATUSES = ["Unreachable", "Not interested"] as const;

export type CleanLead = {
  rowNumber: number;
  mobile: string | null; // null = no readable number: kept as "number needs fixing"
  mobileRaw: string | null;
  otherMobiles: string | null;
  problem: string | null;
  consumerName: string | null;
  firstName: string | null;
  electricityConsumerNo: string | null;
  /** The row's State column if it names a state, else the state chosen on the Import page. */
  stateId: number;
  districtId: number | null;
  districtName: string | null;
  districtRaw: string | null;
  address: string | null;
  units: string | null;
  billAmount: string | null;
  leadSource: string | null;
  leadDate: string;
  waStatus: string | null;
  priority: string | null;
};

export type DuplicateRow = {
  rowNumber: number;
  mobile: string;
  name: string | null;
  where: "crm" | "file";
  leadId?: number;
  owner?: string | null;
  status?: string;
  willReopen?: boolean;
};

/** Rows without a usable number. Company numbers are dropped; every other one is kept as a lead to fix. */
export type InvalidRow = { rowNumber: number; mobile: string; name: string | null; reason: string; kept: boolean };

export type Analysis = {
  fileName: string;
  kind: FileKind;
  totalRows: number;
  fresh: CleanLead[]; // includes the leads kept without a valid number (mobile null)
  duplicates: DuplicateRow[];
  invalid: InvalidRow[];
  unknownDistricts: { spelling: string; count: number }[];
};

const today = () => new Date().toISOString().slice(0, 10);

/** District spellings of one state, so the same name in two states (Aurangabad) goes to the right one. */
async function districtLookup(stateId: number) {
  const all = await db.select().from(districts).where(eq(districts.stateId, stateId));
  const map = new Map<string, { id: number; name: string }>();
  for (const d of all) {
    map.set(districtKey(d.name), d);
    for (const a of d.aliases) map.set(districtKey(a), d);
  }
  return map;
}

/** State name or code (any case) → state id, for the template's State column. */
async function stateLookup() {
  const map = new Map<string, number>();
  for (const s of await db.select({ id: states.id, code: states.code, name: states.name }).from(states)) {
    map.set(s.name.trim().toLowerCase(), s.id);
    map.set(s.code.trim().toLowerCase(), s.id);
  }
  return map;
}

/** stateId: the state chosen on the page; null = All states, where every new row must name its own. */
export async function analyzeFile(file: File, fallbackSource: string | null, stateId: number | null): Promise<Analysis> {
  const { kind, rows } = await readLeadFile(file);
  const stateMap = await stateLookup();
  const districtMaps = new Map<number, Awaited<ReturnType<typeof districtLookup>>>();
  const districtsOf = async (id: number) => {
    if (!districtMaps.has(id)) districtMaps.set(id, await districtLookup(id));
    return districtMaps.get(id)!;
  };

  const fresh: CleanLead[] = [];
  const duplicates: DuplicateRow[] = [];
  const invalid: InvalidRow[] = [];
  const unknown = new Map<string, number>();
  const seen = new Set<string>();

  const noNumberKey = (raw: string | null, name: string | null) => `${raw ?? ""}|${(name ?? "").toLowerCase()}`;
  const seenNoNumber = new Set<string>();

  for (const { rowNumber, values: v } of rows) {
    const m = readMobile(v.mobile);
    const name = text(v.consumerName) ?? text(v.firstName);
    if (m.company) {
      invalid.push({ rowNumber, mobile: text(v.mobile) ?? "", name, reason: "Company's own number", kept: false });
      continue;
    }
    if (m.mobile) {
      if (seen.has(m.mobile)) {
        duplicates.push({ rowNumber, mobile: m.mobile, name, where: "file" });
        continue;
      }
      seen.add(m.mobile);
    } else {
      const key = noNumberKey(m.raw, name);
      if (seenNoNumber.has(key)) continue; // same unreadable row twice in one file
      seenNoNumber.add(key);
      invalid.push({ rowNumber, mobile: m.raw ?? "", name, reason: m.problem ?? "No number", kept: true });
    }

    // State column: a known state name or code; blank or unknown → the state chosen on the page.
    const rawState = text(v.state);
    const rowState = (rawState && stateMap.get(rawState.trim().toLowerCase())) || stateId || 0; // 0 = not known, refused below
    if (rawState && !stateMap.has(rawState.trim().toLowerCase())) {
      const k = `State "${rawState}"`;
      unknown.set(k, (unknown.get(k) ?? 0) + 1);
    }
    const rawDistrict = text(v.district);
    const match = rawDistrict ? (await districtsOf(rowState)).get(districtKey(rawDistrict)) : undefined;
    if (rawDistrict && !match) unknown.set(rawDistrict, (unknown.get(rawDistrict) ?? 0) + 1);

    fresh.push({
      rowNumber,
      mobile: m.mobile,
      mobileRaw: m.raw,
      otherMobiles: m.others.length ? m.others.join(", ") : null,
      problem: m.problem,
      consumerName: text(v.consumerName),
      firstName: text(v.firstName),
      electricityConsumerNo: text(v.electricityConsumerNo),
      stateId: rowState,
      districtId: match?.id ?? null,
      districtName: match?.name ?? null,
      districtRaw: match ? null : rawDistrict,
      address: text(v.address),
      units: parseAmount(v.units),
      billAmount: parseAmount(v.billAmount),
      leadSource: readLeadSource(text(v.leadSource)) ?? (kind === "missed" ? "Missed inbound call" : fallbackSource),
      leadDate: parseDate(kind === "missed" ? v.lastAttempt : v.leadDate) ?? today(),
      waStatus: text(v.waStatus),
      priority: text(v.priority),
    });
  }

  // Rows without a number already in the CRM (same text and name): not added again.
  const noNumberInCrm = new Set(
    (
      await db
        .select({ raw: leads.mobileRaw, name: leads.consumerName, first: leads.firstName })
        .from(leads)
        .where(isNull(leads.mobile))
    ).map((l) => noNumberKey(l.raw, l.name ?? l.first)),
  );

  // Check every remaining number against all leads already in the CRM.
  const existing = new Map<string, { id: number; status: string; owner: string | null }>();
  const mobiles = fresh.map((r) => r.mobile).filter((m): m is string => !!m);
  for (let i = 0; i < mobiles.length; i += 1000) {
    const found = await db
      .select({ id: leads.id, mobile: leads.mobile, status: leads.status, owner: users.name })
      .from(leads)
      .leftJoin(users, eq(users.id, leads.ownerId))
      .where(and(inArray(leads.mobile, mobiles.slice(i, i + 1000)), isNull(leads.repeatOf)));
    for (const f of found) if (f.mobile) existing.set(f.mobile, f);
  }

  const reallyNew: CleanLead[] = [];
  for (const r of fresh) {
    if (!r.mobile) {
      const key = noNumberKey(r.mobileRaw, r.consumerName ?? r.firstName);
      if (noNumberInCrm.has(key)) {
        const row = invalid.find((x) => x.rowNumber === r.rowNumber);
        if (row) {
          row.reason += " · already in the CRM";
          row.kept = false;
        }
      } else reallyNew.push(r);
      continue;
    }
    const e = existing.get(r.mobile);
    if (!e) {
      reallyNew.push(r);
      continue;
    }
    duplicates.push({
      rowNumber: r.rowNumber,
      mobile: r.mobile,
      name: r.consumerName ?? r.firstName,
      where: "crm",
      leadId: e.id,
      owner: e.owner,
      status: e.status,
      willReopen: (REOPEN_STATUSES as readonly string[]).includes(e.status),
    });
  }
  duplicates.sort((a, b) => a.rowNumber - b.rowNumber);

  const noState = reallyNew.filter((r) => !r.stateId).map((r) => r.rowNumber);
  if (noState.length)
    throw new ImportFileError(
      `${noState.length.toLocaleString("en-IN")} row${noState.length === 1 ? " has" : "s have"} no state we know (row ${noState.slice(0, 10).join(", ")}${noState.length > 10 ? "…" : ""}). Fill the State column in the file, or choose one state above instead of All states.`,
    );

  return {
    fileName: file.name,
    kind,
    totalRows: rows.length,
    fresh: reallyNew,
    duplicates,
    invalid,
    unknownDistricts: [...unknown].map(([spelling, count]) => ({ spelling, count })).sort((a, b) => b.count - a.count),
  };
}

export type CommitResult = {
  importId: number;
  batchNo: string;
  saved: number;
  needsNumber: number; // saved without a valid number, listed under Unassigned → Needs a number
  duplicates: number;
  reopened: number;
  invalid: number;
};

export async function commitFile(file: File, fallbackSource: string | null, userId: number, stateId: number | null): Promise<CommitResult> {
  const a = await analyzeFile(file, fallbackSource, stateId);
  const note = `Appeared again in ${a.fileName} on ${today().split("-").reverse().join("-")}`;
  const crmDupes = a.duplicates.filter((d) => d.where === "crm");

  return db.transaction(async (tx) => {
    const [imp] = await tx
      .insert(imports)
      .values({
        ...(await nextBatch(tx)),
        fileName: a.fileName,
        source:
          a.kind === "missed"
            ? "Missed inbound call"
            : (mostCommon(a.fresh.map((r) => r.leadSource)) ?? fallbackSource),
        stateId,
        uploadedBy: userId,
        rowsTotal: a.totalRows,
        rowsInvalid: a.invalid.filter((x) => !x.kept).length,
      })
      .returning({ id: imports.id, batchNo: imports.batchNo });

    // Insert new leads. ON CONFLICT skips any number another import saved a moment ago,
    // so the same file imported twice creates zero new leads the second time.
    const now = new Date();
    const inserted: { id: number }[] = [];
    for (let i = 0; i < a.fresh.length; i += 1000) {
      const chunk = a.fresh.slice(i, i + 1000).map((r) => ({
        stateId: r.stateId,
        mobile: r.mobile,
        mobileRaw: r.mobileRaw,
        otherMobiles: r.otherMobiles,
        consumerName: r.consumerName,
        firstName: r.firstName,
        electricityConsumerNo: r.electricityConsumerNo,
        districtId: r.districtId,
        districtRaw: r.districtRaw,
        address: r.address,
        units: r.units,
        billAmount: r.billAmount,
        leadSource: r.leadSource,
        leadDate: r.leadDate,
        waStatus: r.waStatus,
        priority: r.priority,
        status: "New" as const,
        nextCallAt: now,
        importId: imp.id,
      }));
      inserted.push(
        ...(await tx
          .insert(leads)
          .values(chunk)
          .onConflictDoNothing({ target: leads.mobile, where: sql`${leads.repeatOf} IS NULL` })
          .returning({ id: leads.id })),
      );
    }
    for (let i = 0; i < inserted.length; i += 1000) {
      await tx
        .insert(leadEvents)
        .values(
          inserted
            .slice(i, i + 1000)
            .map((l) => ({ leadId: l.id, userId, type: "created" as const, newValue: a.fileName })),
        );
    }

    // Existing leads: add the "appeared again" note; reopen the ones closed as unreachable / not interested.
    const dupIds = crmDupes.map((d) => d.leadId!);
    for (let i = 0; i < dupIds.length; i += 1000) {
      await tx
        .insert(leadEvents)
        .values(
          dupIds.slice(i, i + 1000).map((leadId) => ({ leadId, userId, type: "reappeared" as const, newValue: note })),
        );
    }
    const toReopen = crmDupes.filter((d) => d.willReopen);
    let reopened = 0;
    for (let i = 0; i < toReopen.length; i += 1000) {
      const part = toReopen.slice(i, i + 1000);
      const rows = await tx
        .update(leads)
        .set({ status: "New", ownerId: null, assignedAt: null, nextCallAt: now, doneOn: null, doneBy: null })
        .where(
          and(
            inArray(
              leads.id,
              part.map((d) => d.leadId!),
            ),
            inArray(leads.status, [...REOPEN_STATUSES]),
          ),
        )
        .returning({ id: leads.id });
      reopened += rows.length;
      const byId = new Map(part.map((d) => [d.leadId!, d.status]));
      if (rows.length)
        await tx.insert(leadEvents).values(
          rows.map((r) => ({
            leadId: r.id,
            userId,
            type: "reopened" as const,
            oldValue: byId.get(r.id),
            newValue: "New (unassigned)",
          })),
        );
    }

    const duplicatesTotal = a.duplicates.length + (a.fresh.length - inserted.length);
    await tx
      .update(imports)
      .set({ rowsNew: inserted.length, rowsDuplicate: duplicatesTotal })
      .where(eq(imports.id, imp.id));

    return {
      importId: imp.id,
      batchNo: imp.batchNo,
      saved: inserted.length,
      duplicates: duplicatesTotal,
      reopened,
      needsNumber: a.fresh.filter((r) => !r.mobile).length,
      invalid: a.invalid.filter((x) => !x.kept).length,
    };
  });
}

function mostCommon(values: (string | null)[]): string | null {
  const counts = new Map<string, number>();
  for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best: string | null = null;
  let n = 0;
  for (const [v, c] of counts) if (c > n) [best, n] = [v, c];
  return best;
}
