CREATE TYPE "public"."appointment_status" AS ENUM('booked', 'confirmed', 'rescheduled', 'exported', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."call_outcome" AS ENUM('No answer', 'Busy', 'Switched off', 'Call back later', 'Interested', 'Appointment booked', 'Not interested', 'Already installed', 'Not eligible', 'Wrong number', 'Confirmed', 'Rescheduled', 'Cancelled');--> statement-breakpoint
CREATE TYPE "public"."lead_event_type" AS ENUM('created', 'assigned', 'status_changed', 'reopened', 'edited', 'marked_done');--> statement-breakpoint
CREATE TYPE "public"."lead_status" AS ENUM('New', 'In progress', 'Callback scheduled', 'Appointment booked', 'Exported to SolarOps', 'Not interested', 'Already installed', 'Not eligible', 'Unreachable', 'Wrong number', 'Duplicate');--> statement-breakpoint
CREATE TYPE "public"."role" AS ENUM('admin', 'manager', 'telecaller');--> statement-breakpoint
CREATE TABLE "appointments" (
	"id" serial PRIMARY KEY NOT NULL,
	"lead_id" integer NOT NULL,
	"booked_by" integer NOT NULL,
	"appt_date" date NOT NULL,
	"time_slot" text NOT NULL,
	"address" text NOT NULL,
	"segment" text NOT NULL,
	"status" "appointment_status" DEFAULT 'booked' NOT NULL,
	"exported_at" timestamp with time zone,
	"export_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "batch_contacts" (
	"batch_id" integer NOT NULL,
	"mobile" text NOT NULL,
	"consumer_name" text,
	"units" numeric,
	"bill_amt" numeric,
	CONSTRAINT "batch_contacts_batch_id_mobile_pk" PRIMARY KEY("batch_id","mobile")
);
--> statement-breakpoint
CREATE TABLE "batches" (
	"id" serial PRIMARY KEY NOT NULL,
	"district_id" integer,
	"platform" text NOT NULL,
	"size" integer DEFAULT 0 NOT NULL,
	"tier_mix" text,
	"sent_on" date,
	"file_name" text,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "calls" (
	"id" serial PRIMARY KEY NOT NULL,
	"lead_id" integer NOT NULL,
	"user_id" integer NOT NULL,
	"called_at" timestamp with time zone DEFAULT now() NOT NULL,
	"outcome" "call_outcome" NOT NULL,
	"reason" text,
	"remarks" text,
	"next_call_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "daily_stats" (
	"user_id" integer NOT NULL,
	"date" date NOT NULL,
	"target" integer NOT NULL,
	"on_leave" boolean DEFAULT false NOT NULL,
	"calls_made" integer DEFAULT 0 NOT NULL,
	"connected" integer DEFAULT 0 NOT NULL,
	"appointments" integer DEFAULT 0 NOT NULL,
	"shortfall_reason" text,
	CONSTRAINT "daily_stats_user_id_date_pk" PRIMARY KEY("user_id","date")
);
--> statement-breakpoint
CREATE TABLE "districts" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"zone" text,
	"aliases" text[] DEFAULT '{}'::text[] NOT NULL,
	CONSTRAINT "districts_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "imports" (
	"id" serial PRIMARY KEY NOT NULL,
	"file_name" text NOT NULL,
	"source" text,
	"uploaded_by" integer,
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"rows_total" integer DEFAULT 0 NOT NULL,
	"rows_new" integer DEFAULT 0 NOT NULL,
	"rows_duplicate" integer DEFAULT 0 NOT NULL,
	"rows_invalid" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lead_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"lead_id" integer NOT NULL,
	"user_id" integer,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"type" "lead_event_type" NOT NULL,
	"old_value" text,
	"new_value" text
);
--> statement-breakpoint
CREATE TABLE "leads" (
	"id" serial PRIMARY KEY NOT NULL,
	"mobile" text NOT NULL,
	"consumer_name" text,
	"first_name" text,
	"electricity_consumer_no" text,
	"district_id" integer,
	"address" text,
	"units" numeric,
	"bill_amount" numeric,
	"lead_source" text,
	"lead_date" date,
	"wa_status" text,
	"priority" text,
	"segment" text,
	"status" "lead_status" DEFAULT 'New' NOT NULL,
	"owner_id" integer,
	"assigned_at" timestamp with time zone,
	"next_call_at" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_outcome" "call_outcome",
	"last_called_at" timestamp with time zone,
	"done_on" date,
	"done_by" integer,
	"import_id" integer,
	"batch_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "leads_mobile_10_digits" CHECK ("leads"."mobile" ~ '^[6-9][0-9]{9}$'),
	CONSTRAINT "leads_open_needs_next_call" CHECK ("leads"."status" NOT IN ('New', 'In progress', 'Callback scheduled') OR "leads"."next_call_at" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "lookup_values" (
	"id" serial PRIMARY KEY NOT NULL,
	"list" text NOT NULL,
	"value" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"role" "role" NOT NULL,
	"phone" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"daily_target" integer DEFAULT 150 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_booked_by_users_id_fk" FOREIGN KEY ("booked_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batch_contacts" ADD CONSTRAINT "batch_contacts_batch_id_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."batches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batches" ADD CONSTRAINT "batches_district_id_districts_id_fk" FOREIGN KEY ("district_id") REFERENCES "public"."districts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calls" ADD CONSTRAINT "calls_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calls" ADD CONSTRAINT "calls_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_stats" ADD CONSTRAINT "daily_stats_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "imports" ADD CONSTRAINT "imports_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_events" ADD CONSTRAINT "lead_events_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_events" ADD CONSTRAINT "lead_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_district_id_districts_id_fk" FOREIGN KEY ("district_id") REFERENCES "public"."districts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_done_by_users_id_fk" FOREIGN KEY ("done_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_import_id_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."imports"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_batch_id_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "appointments_date_status_idx" ON "appointments" USING btree ("appt_date","status");--> statement-breakpoint
CREATE INDEX "batch_contacts_mobile_idx" ON "batch_contacts" USING btree ("mobile");--> statement-breakpoint
CREATE INDEX "calls_lead_called_idx" ON "calls" USING btree ("lead_id","called_at");--> statement-breakpoint
CREATE INDEX "calls_user_called_idx" ON "calls" USING btree ("user_id","called_at");--> statement-breakpoint
CREATE INDEX "lead_events_lead_idx" ON "lead_events" USING btree ("lead_id","at");--> statement-breakpoint
CREATE UNIQUE INDEX "leads_mobile_uq" ON "leads" USING btree ("mobile");--> statement-breakpoint
CREATE INDEX "leads_queue_idx" ON "leads" USING btree ("owner_id","status","next_call_at");--> statement-breakpoint
CREATE INDEX "leads_status_date_idx" ON "leads" USING btree ("status","lead_date");--> statement-breakpoint
CREATE INDEX "leads_district_idx" ON "leads" USING btree ("district_id");--> statement-breakpoint
CREATE INDEX "leads_source_idx" ON "leads" USING btree ("lead_source");--> statement-breakpoint
CREATE UNIQUE INDEX "lookup_values_list_value_uq" ON "lookup_values" USING btree ("list","value");