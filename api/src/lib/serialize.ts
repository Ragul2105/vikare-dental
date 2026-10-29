import { toIndiaIso } from "./time";

// Explicit response mappers. Rows are never returned directly, so columns such
// as users.pin_hash can't leak by accident.

type Row = Record<string, any>;

export const userSummary = (u: Row) => ({ id: u.id, name: u.name, role: u.role });

export const staff = (u: Row) => ({
  id: u.id,
  name: u.name,
  role: u.role,
  is_active: u.isActive,
  last_login_at: u.lastLoginAt,
  created_at: u.createdAt,
  updated_at: u.updatedAt,
});

export const patient = (p: Row) => ({
  id: p.id,
  patient_uid: p.patientUid,
  name: p.name,
  mobile: p.mobile,
  age: p.age,
  gender: p.gender,
  address: p.address,
  medical_history: p.medicalHistory,
  allergies: p.allergies,
  whatsapp_enabled: p.whatsappEnabled,
  is_deleted: p.isDeleted,
  created_at: p.createdAt,
  updated_at: p.updatedAt,
});

export const appointment = (a: Row, patientName: string | null) => ({
  id: a.id,
  patient_id: a.patientId,
  patient_name: patientName,
  scheduled_at: toIndiaIso(a.scheduledAt),
  duration_minutes: a.durationMinutes,
  status: a.status,
  reason: a.reason,
  notes: a.notes,
  created_by: a.createdBy,
  created_at: a.createdAt,
  updated_at: a.updatedAt,
});

export const treatment = (t: Row) => ({
  id: t.id,
  name: t.name,
  description: t.description,
  is_active: t.isActive,
  created_at: t.createdAt,
  updated_at: t.updatedAt,
});

export const medication = (m: Row) => ({
  id: m.id,
  name: m.name,
  description: m.description,
  default_dosage: m.defaultDosage,
  is_active: m.isActive,
  created_at: m.createdAt,
  updated_at: m.updatedAt,
});

export const inventoryItem = (i: Row) => ({
  id: i.id,
  item_name: i.itemName,
  sku: i.sku,
  unit: i.unit,
  stock_quantity: i.stockQuantity,
  reorder_threshold: i.reorderThreshold,
  invoice_s3_key: i.invoiceS3Key,
  is_active: i.isActive,
  created_at: i.createdAt,
  updated_at: i.updatedAt,
});

export const activityLog = (l: Row) => ({
  id: l.id,
  user_id: l.userId,
  action: l.action,
  entity_type: l.entityType,
  entity_id: l.entityId,
  details: l.details,
  created_at: l.createdAt,
});
