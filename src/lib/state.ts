// The state the user is working in, picked in the top bar and kept in a cookie. "All states" = no filter.
// Every list, count and dropdown of leads or districts goes through here, so adding a state is only data.
import { and, asc, eq, isNull, or, type SQL, sql, type AnyColumn } from "drizzle-orm";
import { cookies } from "@/server/request";
import { cache } from "@/server/request";
import { db, districts, imports, leads, states } from "@/db";

export const STATE_COOKIE = "state";

export type StateItem = { id: number; name: string; code: string; isActive: boolean };

/** Every state, active first in the order they were added. */
export const allStates = cache(
  async (): Promise<StateItem[]> =>
    db.select({ id: states.id, name: states.name, code: states.code, isActive: states.isActive }).from(states).orderBy(asc(states.id)),
);
export const activeStates = cache(async () => (await allStates()).filter((s) => s.isActive));

/** The chosen state's id, or null for all states. Outside a request (scripts) it is always all states. */
export const currentStateId = cache(async (): Promise<number | null> => {
  let v: string | undefined;
  try {
    v = (await cookies()).get(STATE_COOKIE)?.value;
  } catch {
    return null;
  }
  const id = Number(v);
  if (!Number.isInteger(id) || id <= 0) return null;
  return (await activeStates()).some((s) => s.id === id) ? id : null;
});

export async function currentState(): Promise<StateItem | null> {
  const id = await currentStateId();
  return id ? ((await activeStates()).find((s) => s.id === id) ?? null) : null;
}

/** Drizzle condition: the column (a lead's or district's state_id) is the chosen state. undefined = all states. */
export async function inState(col: AnyColumn = leads.stateId): Promise<SQL | undefined> {
  const id = await currentStateId();
  return id ? eq(col, id) : undefined;
}

/** Imports of one state: files imported for it, and "All states" files that brought it leads. null = every import. */
export function importsOf(stateId: number | null): SQL | undefined {
  if (!stateId) return undefined;
  return or(eq(imports.stateId, stateId), and(isNull(imports.stateId), sql`${imports.id} in (select import_id from leads where state_id = ${stateId})`));
}

/** Raw SQL piece "and <alias>.state_id = n" for hand-written queries; empty for all states. */
export async function andState(alias: string): Promise<SQL> {
  const id = await currentStateId();
  return id ? sql`and ${sql.raw(`"${alias}"`)}.state_id = ${id}` : sql``;
}

/** A state's id by its short code (e.g. "MH"); throws when it is missing, so a sheet never lands in no state. */
export async function stateIdByCode(code: string): Promise<number> {
  const [s] = await db.select({ id: states.id }).from(states).where(eq(states.code, code));
  if (!s) throw new Error(`State ${code} is not set up (Admin → States).`);
  return s.id;
}

/** Districts of the chosen state (all states: every district, with its state in the name). */
export async function districtOptions(): Promise<{ id: number; name: string }[]> {
  const id = await currentStateId();
  const rows = await db
    .select({ id: districts.id, name: districts.name, state: states.code })
    .from(districts)
    .innerJoin(states, eq(states.id, districts.stateId))
    .where(id ? eq(districts.stateId, id) : eq(states.isActive, true))
    .orderBy(asc(states.id), asc(districts.name));
  return rows.map((r) => ({ id: r.id, name: id ? r.name : `${r.name} (${r.state})` }));
}
