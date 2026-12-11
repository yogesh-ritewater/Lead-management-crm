import { sql } from "drizzle-orm";
import { leads } from "@/db";

/**
 * The source as the Leads page shows and filters it. The stored value is left as the file or sheet gave it:
 * - every "VL…" source (VL, VL / Sarpanch, VL AI Call, VL Inbound…) is one source, "VL";
 * - "Employee", "Employee referral", "Reference", "Referral" (any spelling) are "Employee referral";
 * - CALLBACK, CSP and WARM (sheet stages typed in the source column) and a blank source are "Unmapped".
 */
export const UNMAPPED_SOURCE = "Unmapped";
export const EMPLOYEE_SOURCE = "Employee referral";

export const sourceGroup = sql<string>`case
  when ${leads.leadSource} ~* '^\\s*vl' then 'VL'
  when ${leads.leadSource} ~* '(employ|ref+e?r+a?l|referen)' then ${EMPLOYEE_SOURCE}
  when ${leads.leadSource} is null or btrim(${leads.leadSource}) = ''
    or ${leads.leadSource} ~* '(callback|warm|^\\s*csp\\s*$)' then ${UNMAPPED_SOURCE}
  else btrim(${leads.leadSource})
end`;
