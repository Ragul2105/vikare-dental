import { z } from "zod";

// z.guid() accepts any 8-4-4-4-12 hex id, like Python's uuid.UUID (z.uuid() is stricter).
export const id = z.guid();

const pin = z.string().regex(/^\d{4}$/, "PIN must be exactly 4 digits");
const mobile = z.string().regex(/^\+?[0-9]{10,15}$/);
const gender = z.enum(["Male", "Female", "Other"]);
const isoDateTime = z.iso.datetime({ offset: true, local: true });
const isoDate = z.iso.date();

export const loginRequest = z.object({ user_id: id, pin });
export const refreshRequest = z.object({ refresh_token: z.string().min(10) });

export const patientCreate = z.object({
  name: z.string().min(1).max(150),
  mobile,
  age: z.number().int().min(1).max(120).nullish(),
  gender: gender.nullish(),
  address: z.string().nullish(),
  medical_history: z.string().nullish(),
  current_medications: z.string().nullish(),
  allergies: z.string().nullish(),
  blood_type: z.string().max(10).nullish(),
  clinical_flags: z.array(z.string()).default([]),
  was_hospitalized: z.boolean().default(false),
  hospitalization_date: isoDate.nullish(),
  hospitalization_reason: z.string().nullish(),
  past_dental_history: z.string().nullish(),
  whatsapp_enabled: z.boolean().default(true),
  // Registers a second patient with the same name and mobile (e.g. a parent and child sharing a number).
  allow_duplicate: z.boolean().default(false),
});

export const patientUpdate = z.object({
  name: z.string().min(1).max(150).optional(),
  mobile: mobile.optional(),
  age: z.number().int().min(1).max(120).nullish(),
  gender: gender.nullish(),
  address: z.string().nullish(),
  medical_history: z.string().nullish(),
  current_medications: z.string().nullish(),
  allergies: z.string().nullish(),
  blood_type: z.string().max(10).nullish(),
  clinical_flags: z.array(z.string()).nullish(),
  was_hospitalized: z.boolean().nullish(),
  hospitalization_date: isoDate.nullish(),
  hospitalization_reason: z.string().nullish(),
  past_dental_history: z.string().nullish(),
  whatsapp_enabled: z.boolean().optional(),
});

export const patientListQuery = z.object({
  search: z.string().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(20),
});

export const paginationQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(20),
});

export const reasonQuery = z.object({ reason: z.string().min(5).max(500) });
export const optionalReasonQuery = z.object({ reason: z.string().min(5).max(500).optional() });

export const appointmentStatus = z.enum(["scheduled", "in_progress", "completed", "cancelled", "no_show"]);

export const appointmentCreate = z.object({
  patient_id: id,
  scheduled_at: isoDateTime,
  duration_minutes: z.number().int().min(5).max(480),
  reason: z.string().max(500).nullish(),
  notes: z.string().max(2000).nullish(),
  assigned_practitioner_id: id.nullish(),
});

export const appointmentUpdate = z.object({
  scheduled_at: isoDateTime.optional(),
  duration_minutes: z.number().int().min(5).max(480).optional(),
  status: appointmentStatus.optional(),
  reason: z.string().max(500).nullish(),
  notes: z.string().max(2000).nullish(),
  assigned_practitioner_id: id.nullish(),
});

export const appointmentListQuery = z.object({
  date: isoDate.optional(),
  range: z.enum(["day", "week"]).default("day"),
});

const medicationItem = z.object({
  medication_id: id,
  dosage: z.string().min(1).max(100),
  quantity: z.number().int().min(1),
});

// One row of the U / L table on the case sheet. Blank tooth numbers are stored as null.
export const dentalFinding = z.object({
  arch: z.enum(["U", "L"]),
  tooth: z
    .string()
    .trim()
    .max(20)
    .nullish()
    .transform((v) => v || null),
  finding: z.string().trim().min(1).max(500),
});
const dentalFindings = z.array(dentalFinding).max(64);

// A drawn signature, PNG, base64-encoded. Decoded and checked in the visit service.
const signaturePng = z.string().min(1).max(2_000_000);

export const visitConsentCreate = z.object({
  language: z.enum(["en", "ta"]),
  doctor_name: z.string().trim().min(1).max(150),
  procedures: z.string().trim().min(1).max(5000),
  signer_name: z.string().trim().min(1).max(150),
  signer_relationship: z
    .string()
    .trim()
    .max(50)
    .nullish()
    .transform((v) => v || null),
  patient_signature: signaturePng,
  dentist_name: z.string().trim().min(1).max(150),
  dentist_signature: signaturePng,
  dentist_notes: z
    .string()
    .trim()
    .max(2000)
    .nullish()
    .transform((v) => v || null),
});

export const visitCreate = z.object({
  patient_id: id,
  appointment_id: id.nullish(),
  visit_date: isoDate,
  notes: z.string().nullish(),
  diagnosis: z.string().nullish(),
  treatment_ids: z.array(id).default([]),
  medication_items: z.array(medicationItem).default([]),
  follow_up_required: z.boolean().default(false),
  follow_up_date: isoDate.nullish(),
  follow_up_notes: z.string().nullish(),
  dental_findings: dentalFindings.default([]),
  // Every new visit needs the patient's signed consent.
  consent: visitConsentCreate,
});

export const visitUpdate = z.object({
  notes: z.string().nullish(),
  diagnosis: z.string().nullish(),
  treatment_ids: z.array(id).optional(),
  medication_items: z.array(medicationItem).optional(),
  follow_up_required: z.boolean().nullish(),
  follow_up_date: isoDate.nullish(),
  follow_up_notes: z.string().nullish(),
  dental_findings: dentalFindings.optional(),
});

const staffProfile = {
  email: z.string().max(255).nullish(),
  mobile: mobile.nullish(),
  job_title: z.string().max(100).nullish(),
  schedule: z.string().max(150).nullish(),
};

export const staffCreate = z.object({
  name: z.string().min(1).max(100),
  role: z.enum(["admin", "staff"]),
  pin,
  ...staffProfile,
});

export const staffUpdate = z.object({
  name: z.string().min(1).max(100).optional(),
  role: z.enum(["admin", "staff"]).optional(),
  is_active: z.boolean().optional(),
  ...staffProfile,
});

export const pinReset = z.object({ new_pin: pin });

export const treatmentCreate = z.object({
  name: z.string().min(1).max(150),
  description: z.string().nullish(),
  is_active: z.boolean().default(true),
});
export const treatmentUpdate = z.object({
  name: z.string().min(1).max(150).optional(),
  description: z.string().nullish(),
  is_active: z.boolean().optional(),
});

export const medicationCreate = z.object({
  name: z.string().min(1).max(150),
  description: z.string().nullish(),
  default_dosage: z.string().max(100).nullish(),
  is_active: z.boolean().default(true),
});
export const medicationUpdate = z.object({
  name: z.string().min(1).max(150).optional(),
  description: z.string().nullish(),
  default_dosage: z.string().max(100).nullish(),
  is_active: z.boolean().optional(),
});

export const inventoryCreate = z.object({
  item_name: z.string().min(1).max(150),
  sku: z.string().min(1).max(50),
  unit: z.string().min(1).max(30).default("unit"),
  stock_quantity: z.number().int().min(0).default(0),
  reorder_threshold: z.number().int().min(0).default(0),
});
export const inventoryUpdate = z.object({
  item_name: z.string().min(1).max(150).optional(),
  sku: z.string().min(1).max(50).optional(),
  unit: z.string().min(1).max(30).optional(),
  stock_quantity: z.number().int().min(0).optional(),
  reorder_threshold: z.number().int().min(0).optional(),
  is_active: z.boolean().optional(),
});
