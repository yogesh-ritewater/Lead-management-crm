-- The sheet's own Lead ID ("RS-0397"), kept with each lead. A lead that comes without one gets the next number
-- (the highest RS- number + 1) from lead_code_seq; scripts/fill-lead-ids.ts fills the sheet's IDs and sets it.
CREATE SEQUENCE IF NOT EXISTS "lead_code_seq";--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "sheet_lead_id" text;--> statement-breakpoint
ALTER TABLE "leads" ALTER COLUMN "sheet_lead_id" SET DEFAULT ('RS-' || nextval('lead_code_seq'));--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "leads_sheet_lead_id_uq" ON "leads" ("sheet_lead_id");
