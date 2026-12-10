// One call per customer from the Google Sheet.
import { sql } from "drizzle-orm";

/**
 * True when a lead row's sheet call is a real call of its own. A repeated sheet row (same mobile as an earlier
 * row, repeat_of set) that has the same "Called on" day and telecaller as that first row is the same phone call
 * written twice, so it is not counted again. `t` is the leads table name or alias used in the query.
 */
export const ownSheetCall = (t: string) =>
  sql.raw(`not (${t}.repeat_of is not null and exists (
    select 1 from leads f where f.id = ${t}.repeat_of
      and f.sheet_called_on = ${t}.sheet_called_on and f.sheet_caller_id = ${t}.sheet_caller_id))`);
