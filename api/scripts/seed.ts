// Seeds users and starter master data. Safe to re-run: it only fills empty tables.
//
//   DATABASE_URL=... PIN_PEPPER=... npm run db:seed
//
// Development defaults are Dr. Admin / 1234 and Front Desk / 5678. In production
// set ADMIN_PIN and STAFF_PIN: the script refuses the default PINs there.
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { medicationMasters, treatmentMasters, users } from "../src/db/schema";
import { hashPin } from "../src/lib/security";

const url = process.env.DATABASE_URL;
const pepper = process.env.PIN_PEPPER;
if (!url || !pepper) throw new Error("DATABASE_URL and PIN_PEPPER are required");

const production = process.env.ENVIRONMENT === "production";
const adminPin = process.env.ADMIN_PIN ?? "1234";
const staffPin = process.env.STAFF_PIN ?? "5678";
if (production && (!process.env.ADMIN_PIN || !process.env.STAFF_PIN)) {
  throw new Error("Set ADMIN_PIN and STAFF_PIN when seeding a production database.");
}

const client = postgres(url, { max: 1, onnotice: () => {} });
const db = drizzle(client);

if ((await db.select({ id: users.id }).from(users).limit(1)).length === 0) {
  await db.insert(users).values([
    { name: "Dr. Admin", role: "admin", pinHash: await hashPin(adminPin, { PIN_PEPPER: pepper }) },
    { name: "Front Desk", role: "staff", pinHash: await hashPin(staffPin, { PIN_PEPPER: pepper }) },
  ]);
  console.log("Seeded users: Dr. Admin, Front Desk");
}
if ((await db.select({ id: treatmentMasters.id }).from(treatmentMasters).limit(1)).length === 0) {
  await db.insert(treatmentMasters).values([
    { name: "Scaling", description: "Dental scaling" },
    { name: "Root Canal", description: "Root canal treatment" },
    { name: "Filling", description: "Dental filling" },
  ]);
  console.log("Seeded treatments");
}
if ((await db.select({ id: medicationMasters.id }).from(medicationMasters).limit(1)).length === 0) {
  await db.insert(medicationMasters).values([
    { name: "Amoxicillin", description: "Antibiotic", defaultDosage: "500mg" },
    { name: "Ibuprofen", description: "Pain relief", defaultDosage: "400mg" },
    { name: "Paracetamol", description: "Pain relief and fever", defaultDosage: "650mg" },
  ]);
  console.log("Seeded medications");
}
await client.end();
