import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgSequence,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => ts("created_at").notNull().defaultNow();
const updatedAt = () =>
  ts("updated_at")
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

// Patient UIDs come from a sequence. The Python backend used COUNT(*)+1, which
// can hand out duplicates under concurrent inserts.
export const patientUidSeq = pgSequence("patient_uid_seq");

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: varchar("name", { length: 100 }).notNull().unique(),
    role: varchar("role", { length: 20 }).notNull(),
    email: varchar("email", { length: 255 }),
    mobile: varchar("mobile", { length: 15 }),
    jobTitle: varchar("job_title", { length: 100 }),
    schedule: varchar("schedule", { length: 150 }),
    pinHash: varchar("pin_hash", { length: 255 }).notNull(),
    isActive: boolean("is_active").notNull().default(true),
    lastLoginAt: ts("last_login_at"),
    failedPinAttempts: integer("failed_pin_attempts").notNull().default(0),
    lockedUntil: ts("locked_until"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("ix_users_role").on(t.role)],
);

export const patients = pgTable(
  "patients",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    patientUid: varchar("patient_uid", { length: 20 }).notNull().unique(),
    name: varchar("name", { length: 150 }).notNull(),
    age: integer("age"),
    gender: varchar("gender", { length: 10 }),
    mobile: varchar("mobile", { length: 15 }).notNull(),
    whatsappEnabled: boolean("whatsapp_enabled").notNull().default(true),
    address: text("address"),
    medicalHistory: text("medical_history"),
    currentMedications: text("current_medications"),
    allergies: text("allergies"),
    bloodType: varchar("blood_type", { length: 10 }),
    clinicalFlags: jsonb("clinical_flags").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    wasHospitalized: boolean("was_hospitalized").notNull().default(false),
    hospitalizationDate: date("hospitalization_date", { mode: "string" }),
    hospitalizationReason: text("hospitalization_reason"),
    pastDentalHistory: text("past_dental_history"),
    isDeleted: boolean("is_deleted").notNull().default(false),
    deletedAt: ts("deleted_at"),
    deletionReason: text("deletion_reason"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("ix_patients_name").on(t.name),
    index("ix_patients_mobile").on(t.mobile),
    index("ix_patients_is_deleted").on(t.isDeleted),
  ],
);

export const appointments = pgTable(
  "appointments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id),
    scheduledAt: ts("scheduled_at").notNull(),
    durationMinutes: integer("duration_minutes").notNull().default(30),
    status: varchar("status", { length: 20 }).notNull().default("scheduled"),
    reason: text("reason"),
    notes: text("notes"),
    assignedPractitionerId: uuid("assigned_practitioner_id").references(() => users.id),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("ix_appointments_patient_id").on(t.patientId),
    index("ix_appointments_assigned_practitioner_id").on(t.assignedPractitionerId),
    index("ix_appointments_scheduled_at").on(t.scheduledAt),
    index("ix_appointments_status").on(t.status),
  ],
);

export const visits = pgTable(
  "visits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id),
    appointmentId: uuid("appointment_id").references(() => appointments.id),
    visitDate: date("visit_date", { mode: "string" }).notNull(),
    notes: text("notes"),
    diagnosis: text("diagnosis"),
    followUpRequired: boolean("follow_up_required").notNull().default(false),
    followUpDate: date("follow_up_date", { mode: "string" }),
    followUpNotes: text("follow_up_notes"),
    // Upper (U) / lower (L) tooth findings from the case sheet: tooth number and what was found.
    dentalFindings: jsonb("dental_findings").$type<DentalFinding[]>().notNull().default(sql`'[]'::jsonb`),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("ix_visits_patient_id").on(t.patientId),
    index("ix_visits_visit_date").on(t.visitDate),
  ],
);

export const treatmentMasters = pgTable(
  "treatment_masters",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: varchar("name", { length: 150 }).notNull().unique(),
    description: text("description"),
    isActive: boolean("is_active").notNull().default(true),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("ix_treatment_masters_is_active").on(t.isActive)],
);

export const medicationMasters = pgTable(
  "medication_masters",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: varchar("name", { length: 150 }).notNull().unique(),
    description: text("description"),
    defaultDosage: varchar("default_dosage", { length: 100 }),
    isActive: boolean("is_active").notNull().default(true),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("ix_medication_masters_is_active").on(t.isActive)],
);

export const visitTreatments = pgTable(
  "visit_treatments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    visitId: uuid("visit_id")
      .notNull()
      .references(() => visits.id),
    treatmentId: uuid("treatment_id")
      .notNull()
      .references(() => treatmentMasters.id),
    notes: text("notes"),
  },
  (t) => [
    index("ix_visit_treatments_visit_id").on(t.visitId),
    index("ix_visit_treatments_treatment_id").on(t.treatmentId),
  ],
);

export const visitMedications = pgTable(
  "visit_medications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    visitId: uuid("visit_id")
      .notNull()
      .references(() => visits.id),
    medicationId: uuid("medication_id")
      .notNull()
      .references(() => medicationMasters.id),
    dosage: varchar("dosage", { length: 100 }).notNull(),
    quantity: integer("quantity").notNull(),
  },
  (t) => [
    index("ix_visit_medications_visit_id").on(t.visitId),
    index("ix_visit_medications_medication_id").on(t.medicationId),
  ],
);

// The column names s3_key / photo_url are kept from the Python schema. `s3_key`
// is now an R2 object key.
export const visitPhotos = pgTable(
  "visit_photos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    visitId: uuid("visit_id")
      .notNull()
      .references(() => visits.id),
    s3Key: varchar("s3_key", { length: 500 }).notNull(),
    photoUrl: varchar("photo_url", { length: 1000 }).notNull(),
    caption: text("caption"),
    uploadedBy: uuid("uploaded_by")
      .notNull()
      .references(() => users.id),
    uploadedAt: ts("uploaded_at").notNull().defaultNow(),
  },
  (t) => [
    index("ix_visit_photos_visit_id").on(t.visitId),
    index("ix_visit_photos_uploaded_at").on(t.uploadedAt),
  ],
);

export type DentalFinding = { arch: "U" | "L"; tooth: string | null; finding: string };

/** The signed "Permission for dental procedure(s)" form, one per visit. */
export const visitConsents = pgTable("visit_consents", {
  id: uuid("id").primaryKey().defaultRandom(),
  visitId: uuid("visit_id")
    .notNull()
    .unique()
    .references(() => visits.id),
  // "en" or "ta": the language the patient read and signed.
  language: varchar("language", { length: 2 }).notNull(),
  doctorName: varchar("doctor_name", { length: 150 }).notNull(),
  procedures: text("procedures").notNull(),
  signerName: varchar("signer_name", { length: 150 }).notNull(),
  // Null when the patient signs personally; otherwise e.g. "Father", "Guardian".
  signerRelationship: varchar("signer_relationship", { length: 50 }),
  patientSignatureKey: varchar("patient_signature_key", { length: 500 }).notNull(),
  dentistName: varchar("dentist_name", { length: 150 }).notNull(),
  dentistSignatureKey: varchar("dentist_signature_key", { length: 500 }).notNull(),
  dentistNotes: text("dentist_notes"),
  signedAt: ts("signed_at").notNull().defaultNow(),
  createdBy: uuid("created_by")
    .notNull()
    .references(() => users.id),
});

export const prescriptions = pgTable("prescriptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  visitId: uuid("visit_id")
    .notNull()
    .unique()
    .references(() => visits.id),
  s3Key: varchar("s3_key", { length: 500 }).notNull(),
  pdfUrl: varchar("pdf_url", { length: 1000 }).notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const inventoryItems = pgTable(
  "inventory_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    itemName: varchar("item_name", { length: 150 }).notNull(),
    sku: varchar("sku", { length: 50 }).notNull().unique(),
    unit: varchar("unit", { length: 30 }).notNull().default("unit"),
    stockQuantity: integer("stock_quantity").notNull().default(0),
    reorderThreshold: integer("reorder_threshold").notNull().default(0),
    invoiceS3Key: varchar("invoice_s3_key", { length: 500 }),
    isActive: boolean("is_active").notNull().default(true),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("ix_inventory_items_item_name").on(t.itemName)],
);

export const activityLogs = pgTable(
  "activity_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").references(() => users.id),
    action: varchar("action", { length: 20 }).notNull(),
    entityType: varchar("entity_type", { length: 50 }).notNull(),
    entityId: varchar("entity_id", { length: 100 }),
    details: jsonb("metadata").$type<Record<string, unknown> | null>(),
    createdAt: createdAt(),
  },
  (t) => [
    index("ix_activity_logs_user_id").on(t.userId),
    index("ix_activity_logs_entity_type").on(t.entityType),
    index("ix_activity_logs_created_at").on(t.createdAt),
  ],
);

export const whatsappMessages = pgTable(
  "whatsapp_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id),
    appointmentId: uuid("appointment_id").references(() => appointments.id),
    messageType: varchar("message_type", { length: 50 }).notNull(),
    status: varchar("status", { length: 20 }).notNull(),
    details: jsonb("details").$type<Record<string, unknown> | null>(),
    createdAt: createdAt(),
  },
  (t) => [
    index("ix_whatsapp_messages_patient_id").on(t.patientId),
    index("ix_whatsapp_messages_message_type").on(t.messageType),
    // Prevents a reminder being sent twice for the same appointment and window.
    uniqueIndex("ux_whatsapp_reminder_sent")
      .on(t.appointmentId, t.messageType)
      .where(sql`${t.status} = 'sent'`),
  ],
);
