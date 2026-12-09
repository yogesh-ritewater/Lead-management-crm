// Admin → States: the states the business works in and each one's districts. Adding a state or a district is
// only data: every page already filters by the state chosen in the top bar.
import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { db, districts, leads, states, telecallerDistricts } from "@/db";
import { districtKey } from "@/lib/import/normalize";
import { AdminError } from "./service";

const clean = (v: string) => v.trim().replace(/\s+/g, " ");

export async function listStatesWithCounts() {
  return db
    .select({
      id: states.id,
      name: states.name,
      code: states.code,
      isActive: states.isActive,
      districts: sql<number>`(select count(*) from districts d where d.state_id = "states"."id")`.mapWith(Number),
      leads: sql<number>`(select count(*) from leads l where l.state_id = "states"."id")`.mapWith(Number),
    })
    .from(states)
    .orderBy(asc(states.id));
}

export async function listDistricts(stateId: number) {
  return db
    .select({
      id: districts.id,
      name: districts.name,
      aliases: districts.aliases,
      leads: sql<number>`(select count(*) from leads l where l.district_id = "districts"."id")`.mapWith(Number),
    })
    .from(districts)
    .where(eq(districts.stateId, stateId))
    .orderBy(asc(districts.name));
}

export async function addState(nameRaw: string, codeRaw: string) {
  const name = clean(nameRaw);
  const code = codeRaw.trim().toUpperCase();
  if (name.length < 2 || name.length > 60) throw new AdminError("Enter the state's name.");
  if (!/^[A-Z]{2,4}$/.test(code)) throw new AdminError("The short code is 2–4 letters, e.g. MH, MP, BR.");
  const clash = await db
    .select({ name: states.name, code: states.code })
    .from(states)
    .where(sql`lower(${states.name}) = lower(${name}) or ${states.code} = ${code}`);
  if (clash.length) throw new AdminError(`${clash[0].name} (${clash[0].code}) already uses that name or code.`);
  const [s] = await db.insert(states).values({ name, code }).returning({ id: states.id });
  return s.id;
}

export async function setStateActive(stateId: number, isActive: boolean) {
  await db.update(states).set({ isActive }).where(eq(states.id, stateId));
}

/**
 * Adds districts to a state, one per line. Other spellings may follow a colon: "Khandwa: East Nimar, Khandva".
 * A name or spelling the state already has is skipped. Returns how many were added and skipped.
 */
export async function addDistricts(stateId: number, text: string) {
  const [st] = await db.select({ id: states.id }).from(states).where(eq(states.id, stateId));
  if (!st) throw new AdminError("Choose a state first.");
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) throw new AdminError("Type at least one district, one per line.");
  if (lines.length > 200) throw new AdminError("Up to 200 districts at a time.");

  const have = await db.select({ name: districts.name, aliases: districts.aliases }).from(districts).where(eq(districts.stateId, stateId));
  const taken = new Set(have.flatMap((d) => [d.name, ...d.aliases].map(districtKey)));
  const rows: { stateId: number; name: string; aliases: string[] }[] = [];
  let skipped = 0;
  for (const line of lines) {
    const [n, rest = ""] = line.split(":");
    const name = clean(n);
    const aliases = [...new Set(rest.split(",").map(clean).filter((a) => a && districtKey(a) !== districtKey(name)))];
    if (!name || name.length > 60 || taken.has(districtKey(name))) {
      skipped++;
      continue;
    }
    taken.add(districtKey(name));
    const freeAliases = aliases.filter((a) => !taken.has(districtKey(a)));
    for (const a of freeAliases) taken.add(districtKey(a));
    rows.push({ stateId, name, aliases: freeAliases });
  }
  if (rows.length) await db.insert(districts).values(rows).onConflictDoNothing();
  return { added: rows.length, skipped };
}

/** Other spellings of a district, as a comma-separated list. One the state already uses elsewhere is refused. */
export async function setAliases(districtId: number, text: string) {
  const [d] = await db.select({ stateId: districts.stateId, name: districts.name }).from(districts).where(eq(districts.id, districtId));
  if (!d) throw new AdminError("That district no longer exists.");
  const aliases = [...new Set(text.split(",").map(clean).filter((a) => a && districtKey(a) !== districtKey(d.name)))];
  const others = await db
    .select({ name: districts.name, aliases: districts.aliases })
    .from(districts)
    .where(and(eq(districts.stateId, d.stateId), sql`${districts.id} <> ${districtId}`));
  for (const a of aliases) {
    const owner = others.find((o) => [o.name, ...o.aliases].some((x) => districtKey(x) === districtKey(a)));
    if (owner) throw new AdminError(`"${a}" is already ${owner.name}'s spelling.`);
  }
  await db.update(districts).set({ aliases }).where(eq(districts.id, districtId));
}

/** Removes a district typed by mistake. A district with leads stays: its leads would lose their district. */
export async function deleteDistrict(districtId: number) {
  const n = await db.$count(leads, eq(leads.districtId, districtId));
  if (n) throw new AdminError(`This district has ${n.toLocaleString("en-IN")} leads, so it stays.`);
  const b = await db.execute(sql`select 1 from batches where district_id = ${districtId} limit 1`);
  if (b.rows.length) throw new AdminError("A calling batch uses this district, so it stays.");
  await db.transaction(async (tx) => {
    await tx.delete(telecallerDistricts).where(eq(telecallerDistricts.districtId, districtId));
    await tx.delete(districts).where(eq(districts.id, districtId));
  });
}
