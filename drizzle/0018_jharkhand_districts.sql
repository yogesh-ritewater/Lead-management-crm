-- Jharkhand was added in the app as "Jharkhan" with no districts. Correct the name (or add the state) and give it its 24 districts.
INSERT INTO "states" ("name", "code") VALUES ('Jharkhand', 'JH') ON CONFLICT ("code") DO UPDATE SET "name" = EXCLUDED."name";--> statement-breakpoint
INSERT INTO "districts" ("state_id", "name", "aliases")
SELECT s."id", d."name", d."aliases" FROM "states" s, (VALUES
  ('Bokaro', ARRAY['Bokaro Steel City']), ('Chatra', ARRAY[]::text[]), ('Deoghar', ARRAY['Devghar']), ('Dhanbad', ARRAY[]::text[]),
  ('Dumka', ARRAY[]::text[]), ('East Singhbhum', ARRAY['Purbi Singhbhum', 'Jamshedpur']), ('Garhwa', ARRAY[]::text[]), ('Giridih', ARRAY[]::text[]),
  ('Godda', ARRAY[]::text[]), ('Gumla', ARRAY[]::text[]), ('Hazaribagh', ARRAY['Hazaribag']), ('Jamtara', ARRAY[]::text[]),
  ('Khunti', ARRAY[]::text[]), ('Koderma', ARRAY['Kodarma']), ('Latehar', ARRAY[]::text[]), ('Lohardaga', ARRAY[]::text[]),
  ('Pakur', ARRAY['Pakaur']), ('Palamu', ARRAY['Palamau', 'Daltonganj', 'Medininagar']), ('Ramgarh', ARRAY[]::text[]), ('Ranchi', ARRAY[]::text[]),
  ('Sahibganj', ARRAY['Sahebganj']), ('Seraikela Kharsawan', ARRAY['Saraikela Kharsawan', 'Seraikela', 'Saraikela']), ('Simdega', ARRAY[]::text[]),
  ('West Singhbhum', ARRAY['Paschimi Singhbhum', 'Pashchimi Singhbhum', 'Chaibasa'])
) AS d("name", "aliases") WHERE s."code" = 'JH'
ON CONFLICT ("state_id", "name") DO NOTHING;
