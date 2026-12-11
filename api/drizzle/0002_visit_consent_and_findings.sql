CREATE TABLE "visit_consents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"visit_id" uuid NOT NULL,
	"language" varchar(2) NOT NULL,
	"doctor_name" varchar(150) NOT NULL,
	"procedures" text NOT NULL,
	"signer_name" varchar(150) NOT NULL,
	"signer_relationship" varchar(50),
	"patient_signature_key" varchar(500) NOT NULL,
	"dentist_name" varchar(150) NOT NULL,
	"dentist_signature_key" varchar(500) NOT NULL,
	"dentist_notes" text,
	"signed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	CONSTRAINT "visit_consents_visit_id_unique" UNIQUE("visit_id")
);
--> statement-breakpoint
ALTER TABLE "visits" ADD COLUMN "dental_findings" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "visit_consents" ADD CONSTRAINT "visit_consents_visit_id_visits_id_fk" FOREIGN KEY ("visit_id") REFERENCES "public"."visits"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_consents" ADD CONSTRAINT "visit_consents_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;