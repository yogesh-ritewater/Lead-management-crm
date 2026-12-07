ALTER TYPE "public"."lead_event_type" ADD VALUE 'reappeared';--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "district_raw" text;