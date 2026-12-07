CREATE INDEX "appointments_lead_idx" ON "appointments" USING btree ("lead_id");--> statement-breakpoint
CREATE INDEX "lead_events_type_at_idx" ON "lead_events" USING btree ("type","at");--> statement-breakpoint
CREATE INDEX "leads_batch_idx" ON "leads" USING btree ("batch_id");--> statement-breakpoint
CREATE INDEX "leads_repeat_of_idx" ON "leads" USING btree ("repeat_of");--> statement-breakpoint
CREATE INDEX "leads_sheet_called_idx" ON "leads" USING btree ("sheet_called_on","sheet_caller_id");--> statement-breakpoint
CREATE INDEX "leads_created_idx" ON "leads" USING btree ("created_at");