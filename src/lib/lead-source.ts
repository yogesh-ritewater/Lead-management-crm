import { sql } from "drizzle-orm";
import { leads } from "@/db";

/**
 * The source as the Leads page shows and filters it. The stored value is left as the file or sheet gave it;
 * only this grouping cleans it up, so the Source list has one entry per real source:
 * - VL: every "VL…" source (VL, VL / Sarpanch, VL AI Call, VL Inbound, VL/Inbound…)
 * - Employee referral: "Employee", "Employee referral", "Reference", "Referral" (any spelling)
 * - WhatsApp: Whatsapp, whatsapp, whats app…   - Interakt: Interakt, Interakt WA
 * - Meta Ads: MetaAdvt, Meta Advt, Meta Ads     - Raya, FE, CP, Website, Inbound, Personaly (any case)
 * - Unmapped: everything else — blank, sheet stages or priorities typed in the source column (CALLBACK, WARM,
 *   CSP, BRIEF, LOW), "Unknown", "No", dates, people's names.
 */
export const UNMAPPED_SOURCE = "Unmapped";
export const EMPLOYEE_SOURCE = "Employee referral";

const s = sql`btrim(coalesce(${leads.leadSource}, ''))`;
export const sourceGroup = sql<string>`case
  when ${s} ~* '^vl' then 'VL'
  when ${s} ~* '(employ|ref+e?r+a?l|referen)' then ${EMPLOYEE_SOURCE}
  when ${s} ~* 'whats[[:space:]]*app' then 'WhatsApp'
  when ${s} ~* '^interakt' then 'Interakt'
  when ${s} ~* '^meta' then 'Meta Ads'
  when ${s} ~* '^raya' then 'Raya'
  when ${s} ~* '^fe$' then 'FE'
  when ${s} ~* '^cp$' then 'CP'
  when ${s} ~* '^website' then 'Website'
  when ${s} ~* '^inbound' then 'Inbound'
  when ${s} ~* '^personal' then 'Personaly'
  else ${UNMAPPED_SOURCE}
end`;

/**
 * Who brought the lead, for Employee referral and FE leads: the "Field Expert Assigned" name from the Google Sheet
 * (column W), as the sheet import wrote it into the lead's history ("… · field expert Sachin Mool · …").
 * The latest sheet note wins. Empty for other sources. (Names leads.id in full: Drizzle leaves a lone table's columns
 * unqualified, and a bare "id" inside this subquery would be the event's.)
 */
export const referrerName = sql<string | null>`case when ${sourceGroup} in (${EMPLOYEE_SOURCE}, 'FE') then (
  select nullif(btrim(substring(e.new_value from 'field expert ([^·]+)')), '')
    from lead_events e
    where e.lead_id = "leads"."id" and e.new_value like 'From the Google Sheet:%field expert %'
    order by e.at desc limit 1
) end`;
