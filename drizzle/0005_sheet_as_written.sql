ALTER TABLE "leads" DROP CONSTRAINT "leads_open_needs_next_call";--> statement-breakpoint
DROP INDEX "leads_mobile_uq";--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "sheet_row" integer;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "sheet_stage" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "repeat_of" integer;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_repeat_of_leads_id_fk" FOREIGN KEY ("repeat_of") REFERENCES "public"."leads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "leads_sheet_row_uq" ON "leads" USING btree ("sheet_row");--> statement-breakpoint
CREATE UNIQUE INDEX "leads_mobile_uq" ON "leads" USING btree ("mobile") WHERE "leads"."repeat_of" IS NULL;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_open_needs_next_call" CHECK ("leads"."status" NOT IN ('New', 'In progress', 'Callback scheduled') OR "leads"."next_call_at" IS NOT NULL OR "leads"."sheet_row" IS NOT NULL);