CREATE TABLE "states" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"code" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "states_name_unique" UNIQUE("name"),
	CONSTRAINT "states_code_unique" UNIQUE("code")
);
--> statement-breakpoint
INSERT INTO "states" ("name", "code") VALUES ('Maharashtra', 'MH'), ('Madhya Pradesh', 'MP'), ('Bihar', 'BR');--> statement-breakpoint
ALTER TABLE "districts" DROP CONSTRAINT "districts_name_unique";--> statement-breakpoint
-- The districts already in the app are Maharashtra's; so are any leads already in it.
ALTER TABLE "districts" ADD COLUMN "state_id" integer;--> statement-breakpoint
UPDATE "districts" SET "state_id" = (SELECT "id" FROM "states" WHERE "code" = 'MH');--> statement-breakpoint
ALTER TABLE "districts" ALTER COLUMN "state_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "imports" ADD COLUMN "state_id" integer;--> statement-breakpoint
UPDATE "imports" SET "state_id" = (SELECT "id" FROM "states" WHERE "code" = 'MH');--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "state_id" integer;--> statement-breakpoint
UPDATE "leads" SET "state_id" = (SELECT "id" FROM "states" WHERE "code" = 'MH');--> statement-breakpoint
ALTER TABLE "leads" ALTER COLUMN "state_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "districts" ADD CONSTRAINT "districts_state_id_states_id_fk" FOREIGN KEY ("state_id") REFERENCES "public"."states"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "imports" ADD CONSTRAINT "imports_state_id_states_id_fk" FOREIGN KEY ("state_id") REFERENCES "public"."states"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_state_id_states_id_fk" FOREIGN KEY ("state_id") REFERENCES "public"."states"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "districts_state_name_uq" ON "districts" USING btree ("state_id","name");--> statement-breakpoint
CREATE INDEX "leads_state_status_idx" ON "leads" USING btree ("state_id","status");--> statement-breakpoint
-- Madhya Pradesh: 55 districts.
INSERT INTO "districts" ("state_id", "name", "aliases")
SELECT s."id", d."name", d."aliases" FROM "states" s, (VALUES
  ('Agar Malwa', ARRAY['Agar']), ('Alirajpur', ARRAY['Ali Rajpur']), ('Anuppur', ARRAY[]::text[]), ('Ashoknagar', ARRAY['Ashok Nagar']),
  ('Balaghat', ARRAY[]::text[]), ('Barwani', ARRAY['Badwani']), ('Betul', ARRAY[]::text[]), ('Bhind', ARRAY[]::text[]), ('Bhopal', ARRAY[]::text[]),
  ('Burhanpur', ARRAY[]::text[]), ('Chhatarpur', ARRAY[]::text[]), ('Chhindwara', ARRAY[]::text[]), ('Damoh', ARRAY[]::text[]), ('Datia', ARRAY[]::text[]),
  ('Dewas', ARRAY[]::text[]), ('Dhar', ARRAY[]::text[]), ('Dindori', ARRAY[]::text[]), ('Guna', ARRAY[]::text[]), ('Gwalior', ARRAY[]::text[]),
  ('Harda', ARRAY[]::text[]), ('Indore', ARRAY[]::text[]), ('Jabalpur', ARRAY[]::text[]), ('Jhabua', ARRAY[]::text[]), ('Katni', ARRAY[]::text[]),
  ('Khandwa', ARRAY['East Nimar']), ('Khargone', ARRAY['West Nimar']), ('Maihar', ARRAY[]::text[]), ('Mandla', ARRAY[]::text[]), ('Mandsaur', ARRAY[]::text[]),
  ('Mauganj', ARRAY[]::text[]), ('Morena', ARRAY[]::text[]), ('Narmadapuram', ARRAY['Hoshangabad']), ('Narsinghpur', ARRAY[]::text[]), ('Neemuch', ARRAY[]::text[]),
  ('Niwari', ARRAY[]::text[]), ('Pandhurna', ARRAY[]::text[]), ('Panna', ARRAY[]::text[]), ('Raisen', ARRAY[]::text[]), ('Rajgarh', ARRAY[]::text[]),
  ('Ratlam', ARRAY[]::text[]), ('Rewa', ARRAY[]::text[]), ('Sagar', ARRAY[]::text[]), ('Satna', ARRAY[]::text[]), ('Sehore', ARRAY[]::text[]),
  ('Seoni', ARRAY[]::text[]), ('Shahdol', ARRAY[]::text[]), ('Shajapur', ARRAY[]::text[]), ('Sheopur', ARRAY[]::text[]), ('Shivpuri', ARRAY[]::text[]),
  ('Sidhi', ARRAY[]::text[]), ('Singrauli', ARRAY[]::text[]), ('Tikamgarh', ARRAY[]::text[]), ('Ujjain', ARRAY[]::text[]), ('Umaria', ARRAY[]::text[]),
  ('Vidisha', ARRAY[]::text[])
) AS d("name", "aliases") WHERE s."code" = 'MP';--> statement-breakpoint
-- Bihar: 38 districts.
INSERT INTO "districts" ("state_id", "name", "aliases")
SELECT s."id", d."name", d."aliases" FROM "states" s, (VALUES
  ('Araria', ARRAY[]::text[]), ('Arwal', ARRAY[]::text[]), ('Aurangabad', ARRAY[]::text[]), ('Banka', ARRAY[]::text[]), ('Begusarai', ARRAY[]::text[]),
  ('Bhagalpur', ARRAY[]::text[]), ('Bhojpur', ARRAY['Arrah', 'Ara']), ('Buxar', ARRAY[]::text[]), ('Darbhanga', ARRAY[]::text[]),
  ('East Champaran', ARRAY['Purbi Champaran', 'Motihari']), ('Gaya', ARRAY['Gaya Ji']), ('Gopalganj', ARRAY[]::text[]), ('Jamui', ARRAY[]::text[]),
  ('Jehanabad', ARRAY[]::text[]), ('Kaimur', ARRAY['Bhabua']), ('Katihar', ARRAY[]::text[]), ('Khagaria', ARRAY[]::text[]), ('Kishanganj', ARRAY[]::text[]),
  ('Lakhisarai', ARRAY[]::text[]), ('Madhepura', ARRAY[]::text[]), ('Madhubani', ARRAY[]::text[]), ('Munger', ARRAY[]::text[]), ('Muzaffarpur', ARRAY[]::text[]),
  ('Nalanda', ARRAY['Bihar Sharif']), ('Nawada', ARRAY[]::text[]), ('Patna', ARRAY[]::text[]), ('Purnia', ARRAY['Purnea']), ('Rohtas', ARRAY['Sasaram']),
  ('Saharsa', ARRAY[]::text[]), ('Samastipur', ARRAY[]::text[]), ('Saran', ARRAY['Chhapra']), ('Sheikhpura', ARRAY[]::text[]), ('Sheohar', ARRAY[]::text[]),
  ('Sitamarhi', ARRAY[]::text[]), ('Siwan', ARRAY[]::text[]), ('Supaul', ARRAY[]::text[]), ('Vaishali', ARRAY['Hajipur']),
  ('West Champaran', ARRAY['Paschim Champaran', 'Bettiah'])
) AS d("name", "aliases") WHERE s."code" = 'BR';
