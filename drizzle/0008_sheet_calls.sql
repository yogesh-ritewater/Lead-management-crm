ALTER TABLE "leads" ADD COLUMN "sheet_called_on" date;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "sheet_caller_id" integer;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_sheet_caller_id_users_id_fk" FOREIGN KEY ("sheet_caller_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Fill in from the migrated sheet: its "Called on" date was saved as last_called_at (12:00 IST) and its telecaller as the owner.
-- Leads already called in the app are left out here: their last_called_at is now the app call.
UPDATE "leads" l SET "sheet_called_on" = (l."last_called_at" AT TIME ZONE 'Asia/Kolkata')::date, "sheet_caller_id" = l."owner_id"
WHERE l."sheet_row" IS NOT NULL AND l."last_called_at" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "calls" c WHERE c."lead_id" = l."id");
