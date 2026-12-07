ALTER TABLE "imports" ADD COLUMN "batch_no" text;--> statement-breakpoint
ALTER TABLE "imports" ADD COLUMN "batch_date" date;--> statement-breakpoint
-- Imports made before batch numbers: numbered in order within their IST day.
UPDATE "imports" i SET "batch_date" = (i."uploaded_at" AT TIME ZONE 'Asia/Kolkata')::date,
  "batch_no" = 'B-' || to_char((i."uploaded_at" AT TIME ZONE 'Asia/Kolkata')::date, 'DDMMYYYY') || '-' ||
    lpad((select count(*) from "imports" j where (j."uploaded_at" AT TIME ZONE 'Asia/Kolkata')::date = (i."uploaded_at" AT TIME ZONE 'Asia/Kolkata')::date and j."id" <= i."id")::text, 2, '0');--> statement-breakpoint
ALTER TABLE "imports" ALTER COLUMN "batch_no" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "imports" ALTER COLUMN "batch_date" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "imports" ADD CONSTRAINT "imports_batch_no_unique" UNIQUE("batch_no");
