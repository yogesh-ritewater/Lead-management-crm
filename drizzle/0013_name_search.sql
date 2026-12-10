-- Typo-tolerant name search on the Leads page ("Yogseh" finds "Yogesh"): trigram matching on the lead's name.
CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "leads_name_trgm" ON "leads" USING gin ((lower(coalesce("consumer_name", '') || ' ' || coalesce("first_name", ''))) gin_trgm_ops);
