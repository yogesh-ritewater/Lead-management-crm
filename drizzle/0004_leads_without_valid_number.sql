ALTER TABLE "leads" DROP CONSTRAINT "leads_mobile_10_digits";--> statement-breakpoint
ALTER TABLE "leads" ALTER COLUMN "mobile" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "mobile_raw" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "other_mobiles" text;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_mobile_10_digits" CHECK ("leads"."mobile" IS NULL OR "leads"."mobile" ~ '^[6-9][0-9]{9}$');