import { eq } from "drizzle-orm";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { Db } from "../db/client";
import { medicationMasters, patients, prescriptions, treatmentMasters, visitMedications, visitTreatments, visits } from "../db/schema";
import type { Bindings } from "../env";
import { notFound } from "../lib/errors";
import { putObject, signedUrl } from "../lib/storage";
import { formatDateString, formatIndiaDate, formatIndiaTime12h } from "../lib/time";
import { first } from "./types";

// Prescription PDFs are drawn with pdf-lib's built-in Helvetica. That keeps CPU
// around 1 ms (an embedded TrueType font measured ~16 ms, over the Workers Free
// 10 ms limit), but it only covers Latin text. Characters outside it print as "?".

const PAGE = { width: 595, height: 842, margin: 50 };
const INK = rgb(0.12, 0.16, 0.22);
const MUTED = rgb(0.42, 0.45, 0.5);
const RULE = rgb(0.82, 0.84, 0.86);

class Layout {
  private page: PDFPage;
  private y: number;
  private charset: Set<number>;

  constructor(
    private pdf: PDFDocument,
    private font: PDFFont,
    private bold: PDFFont,
  ) {
    this.page = pdf.addPage([PAGE.width, PAGE.height]);
    this.y = PAGE.height - PAGE.margin;
    this.charset = new Set(font.getCharacterSet());
  }

  private clean(text: string): string {
    return [...text.replace(/\r/g, "")].map((ch) => (ch === "\n" || this.charset.has(ch.codePointAt(0)!) ? ch : "?")).join("");
  }

  private ensure(height: number) {
    if (this.y - height < PAGE.margin) {
      this.page = this.pdf.addPage([PAGE.width, PAGE.height]);
      this.y = PAGE.height - PAGE.margin;
    }
  }

  private wrap(text: string, font: PDFFont, size: number, width: number): string[] {
    const lines: string[] = [];
    for (const paragraph of this.clean(text).split("\n")) {
      let line = "";
      for (const word of paragraph.split(/\s+/).filter(Boolean)) {
        const candidate = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(candidate, size) <= width) {
          line = candidate;
        } else {
          if (line) lines.push(line);
          line = word;
        }
      }
      lines.push(line);
    }
    return lines;
  }

  gap(h: number) {
    this.y -= h;
  }

  line(text: string, opts: { size?: number; bold?: boolean; color?: ReturnType<typeof rgb>; x?: number } = {}) {
    const size = opts.size ?? 11;
    const font = opts.bold ? this.bold : this.font;
    const width = PAGE.width - PAGE.margin * 2 - ((opts.x ?? PAGE.margin) - PAGE.margin);
    for (const l of this.wrap(text, font, size, width)) {
      this.ensure(size + 4);
      this.y -= size;
      this.page.drawText(l, { x: opts.x ?? PAGE.margin, y: this.y, size, font, color: opts.color ?? INK });
      this.y -= 4;
    }
  }

  /** "Label: value" with a bold label. */
  field(label: string, value: string) {
    this.ensure(16);
    const labelText = `${label}: `;
    const labelWidth = this.bold.widthOfTextAtSize(labelText, 11);
    this.y -= 11;
    this.page.drawText(labelText, { x: PAGE.margin, y: this.y, size: 11, font: this.bold, color: INK });
    const lines = this.wrap(value, this.font, 11, PAGE.width - PAGE.margin * 2 - labelWidth);
    lines.forEach((l, i) => {
      if (i > 0) {
        this.ensure(15);
        this.y -= 15;
      }
      this.page.drawText(l, { x: PAGE.margin + labelWidth, y: this.y, size: 11, font: this.font, color: INK });
    });
    this.y -= 5;
  }

  heading(text: string) {
    this.gap(12);
    this.ensure(30);
    this.line(text, { size: 14, bold: true });
    this.page.drawLine({
      start: { x: PAGE.margin, y: this.y },
      end: { x: PAGE.width - PAGE.margin, y: this.y },
      thickness: 0.5,
      color: RULE,
    });
    this.gap(6);
  }

  table(headers: string[], rows: string[][], widths: number[]) {
    const draw = (cells: string[], font: PDFFont, shade: boolean) => {
      const wrapped = cells.map((c, i) => this.wrap(c, font, 10, widths[i] - 12));
      const height = Math.max(...wrapped.map((l) => l.length)) * 14 + 10;
      this.ensure(height);
      let x = PAGE.margin;
      wrapped.forEach((lines, i) => {
        this.page.drawRectangle({
          x,
          y: this.y - height,
          width: widths[i],
          height,
          borderColor: RULE,
          borderWidth: 0.75,
          color: shade ? rgb(0.95, 0.96, 0.97) : undefined,
        });
        lines.forEach((l, li) =>
          this.page.drawText(l, { x: x + 6, y: this.y - 16 - li * 14, size: 10, font, color: INK }),
        );
        x += widths[i];
      });
      this.y -= height;
    };
    draw(headers, this.bold, true);
    rows.forEach((r) => draw(r, this.font, false));
  }
}

async function buildPdf(data: {
  patient: {
    name: string;
    patientUid: string;
    mobile: string;
    age: number | null;
    gender: string | null;
    bloodType: string | null;
    allergies: string | null;
    medicalHistory: string | null;
    currentMedications: string | null;
    pastDentalHistory: string | null;
  };
  visit: {
    visitDate: string;
    diagnosis: string | null;
    notes: string | null;
    followUpRequired: boolean;
    followUpDate: string | null;
    followUpNotes: string | null;
  };
  treatments: string[];
  medications: { name: string; dosage: string; quantity: number }[];
}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const l = new Layout(pdf, font, bold);

  const now = new Date();
  l.line("Vikare Dental Clinic Visit Record", { size: 22, bold: true });
  l.line(`Generated at ${formatIndiaDate(now)} ${formatIndiaTime12h(now)} IST`, { size: 10, color: MUTED });

  l.heading("Patient");
  l.field("Name", data.patient.name);
  l.field("Patient ID", data.patient.patientUid);
  l.field("Mobile", data.patient.mobile);
  l.field("Age / Gender", `${data.patient.age ?? "N/A"} / ${data.patient.gender ?? "N/A"}`);
  l.field("Blood Type", data.patient.bloodType || "N/A");
  l.field("Allergies", data.patient.allergies || "N/A");
  l.field("Medical History", data.patient.medicalHistory || "N/A");
  l.field("Current Medications", data.patient.currentMedications || "N/A");
  l.field("Past Dental History", data.patient.pastDentalHistory || "N/A");

  l.heading("Visit");
  l.field("Date", formatDateString(data.visit.visitDate));
  l.field("Diagnosis", data.visit.diagnosis || "N/A");
  l.field("Notes", data.visit.notes || "N/A");
  if (data.visit.followUpRequired) {
    l.field("Follow-up Date", data.visit.followUpDate ? formatDateString(data.visit.followUpDate) : "Date pending");
    l.field("Follow-up Notes", data.visit.followUpNotes || "N/A");
  }

  l.heading("Treatments");
  if (data.treatments.length) data.treatments.forEach((t) => l.line(`-  ${t}`, { x: PAGE.margin + 8 }));
  else l.line("No treatments recorded.");

  l.heading("Medications");
  if (data.medications.length) {
    const usable = PAGE.width - PAGE.margin * 2;
    l.table(
      ["Medication", "Dosage", "Quantity"],
      data.medications.map((m) => [m.name, m.dosage, String(m.quantity)]),
      [usable * 0.5, usable * 0.3, usable * 0.2],
    );
  } else {
    l.line("No medications prescribed.");
  }
  return pdf.save();
}

export async function getPrescription(db: Db, env: Bindings, visitId: string) {
  const prescription = first(await db.select().from(prescriptions).where(eq(prescriptions.visitId, visitId)));
  if (!prescription) throw notFound("Prescription not found");
  return toResponse(env, prescription);
}

async function toResponse(env: Bindings, p: typeof prescriptions.$inferSelect) {
  return { id: p.id, visit_id: p.visitId, pdf_url: await signedUrl(env, p.s3Key), created_at: p.createdAt };
}

export async function generatePrescription(db: Db, env: Bindings, visitId: string) {
  const existing = first(await db.select().from(prescriptions).where(eq(prescriptions.visitId, visitId)));
  if (existing) return toResponse(env, existing);

  const visit = first(await db.select().from(visits).where(eq(visits.id, visitId)));
  if (!visit) throw notFound("Visit not found");
  const patient = first(await db.select().from(patients).where(eq(patients.id, visit.patientId)));
  if (!patient) throw notFound("Patient not found");

  const treatments = await db
    .select({ name: treatmentMasters.name })
    .from(visitTreatments)
    .innerJoin(treatmentMasters, eq(treatmentMasters.id, visitTreatments.treatmentId))
    .where(eq(visitTreatments.visitId, visitId));
  const medications = await db
    .select({ name: medicationMasters.name, dosage: visitMedications.dosage, quantity: visitMedications.quantity })
    .from(visitMedications)
    .innerJoin(medicationMasters, eq(medicationMasters.id, visitMedications.medicationId))
    .where(eq(visitMedications.visitId, visitId));

  const bytes = await buildPdf({ patient, visit, treatments: treatments.map((t) => t.name), medications });

  const [year, month] = visit.visitDate.split("-");
  const key = `prescriptions/${year}/${month}/${visit.patientId}/${visitId}.pdf`;
  await putObject(env, key, bytes, "application/pdf");

  const [row] = await db
    .insert(prescriptions)
    .values({ visitId, s3Key: key, pdfUrl: key })
    .onConflictDoNothing({ target: prescriptions.visitId })
    .returning();
  // A concurrent request may have inserted first; return whichever row won.
  const prescription = row ?? first(await db.select().from(prescriptions).where(eq(prescriptions.visitId, visitId)))!;
  return toResponse(env, prescription);
}
