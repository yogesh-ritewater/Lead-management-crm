CREATE TABLE "telecaller_districts" (
	"user_id" integer NOT NULL,
	"district_id" integer NOT NULL,
	CONSTRAINT "telecaller_districts_user_id_district_id_pk" PRIMARY KEY("user_id","district_id")
);
--> statement-breakpoint
ALTER TABLE "telecaller_districts" ADD CONSTRAINT "telecaller_districts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "telecaller_districts" ADD CONSTRAINT "telecaller_districts_district_id_districts_id_fk" FOREIGN KEY ("district_id") REFERENCES "public"."districts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "telecaller_districts_district_idx" ON "telecaller_districts" USING btree ("district_id");