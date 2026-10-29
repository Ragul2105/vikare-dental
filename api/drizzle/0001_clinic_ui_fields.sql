ALTER TABLE "appointments" ADD COLUMN "assigned_practitioner_id" uuid;--> statement-breakpoint
ALTER TABLE "patients" ADD COLUMN "current_medications" text;--> statement-breakpoint
ALTER TABLE "patients" ADD COLUMN "blood_type" varchar(10);--> statement-breakpoint
ALTER TABLE "patients" ADD COLUMN "clinical_flags" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "patients" ADD COLUMN "was_hospitalized" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "patients" ADD COLUMN "hospitalization_date" date;--> statement-breakpoint
ALTER TABLE "patients" ADD COLUMN "hospitalization_reason" text;--> statement-breakpoint
ALTER TABLE "patients" ADD COLUMN "past_dental_history" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "email" varchar(255);--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "mobile" varchar(15);--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "job_title" varchar(100);--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "schedule" varchar(150);--> statement-breakpoint
ALTER TABLE "visits" ADD COLUMN "follow_up_required" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "visits" ADD COLUMN "follow_up_date" date;--> statement-breakpoint
ALTER TABLE "visits" ADD COLUMN "follow_up_notes" text;--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_assigned_practitioner_id_users_id_fk" FOREIGN KEY ("assigned_practitioner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ix_appointments_assigned_practitioner_id" ON "appointments" USING btree ("assigned_practitioner_id");