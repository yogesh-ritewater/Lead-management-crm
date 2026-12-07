ALTER TABLE "imports" ADD COLUMN "sheet_sync_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "imports" ADD COLUMN "sheet_synced_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "imports" ADD COLUMN "sheet_rows" text;--> statement-breakpoint
-- Leads that came from the sheet are already in it.
UPDATE "imports" SET "sheet_synced_at" = "uploaded_at", "sheet_rows" = 'came from the sheet' WHERE "source" = 'Sheet migration';
