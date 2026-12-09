// Seeds a development database: users, the 36 Maharashtra districts and the dropdown lists. No leads: those
// come from Import leads. States (and the Madhya Pradesh and Bihar districts) are added by migration 0012.
// Safe to re-run: existing rows are left alone.
// Run: npm run db:seed
import "dotenv/config";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import bcrypt from "bcryptjs";
import { eq, isNull } from "drizzle-orm";
import * as schema from "../src/db/schema";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const db = drizzle(pool, { schema });
const { users, districts, lookupValues, states } = schema;

const USERS: (typeof users.$inferInsert)[] = [
  { name: "Vinay Dorle", email: "vinay@ritewater.in", role: "admin" },
  { name: "Aniket Hinge", email: "aniket@ritewater.in", role: "manager" },
  ...["Naina", "Shivani", "Pallavi", "Anushree", "Bharti"].map((name) => ({
    name,
    email: `${name.toLowerCase()}@ritewater.in`,
    role: "telecaller" as const,
  })),
];

const DISTRICTS = [
  "Ahilyanagar",
  "Akola",
  "Amravati",
  "Beed",
  "Bhandara",
  "Buldhana",
  "Chandrapur",
  "Chhatrapati Sambhajinagar",
  "Dharashiv",
  "Dhule",
  "Gadchiroli",
  "Gondia",
  "Hingoli",
  "Jalgaon",
  "Jalna",
  "Kolhapur",
  "Latur",
  "Mumbai City",
  "Mumbai Suburban",
  "Nagpur",
  "Nanded",
  "Nandurbar",
  "Nashik",
  "Palghar",
  "Parbhani",
  "Pune",
  "Raigad",
  "Ratnagiri",
  "Sangli",
  "Satara",
  "Sindhudurg",
  "Solapur",
  "Thane",
  "Wardha",
  "Washim",
  "Yavatmal",
];
const ALIASES: Record<string, string[]> = {
  Ahilyanagar: ["Ahmednagar", "Ahmadnagar", "Nagar"],
  "Chhatrapati Sambhajinagar": ["Aurangabad", "Sambhajinagar"],
  Dharashiv: ["Osmanabad"],
  Pune: ["Pune District", "Puna", "Poona"],
  Thane: ["Thana"],
};

const LOOKUPS: Record<string, string[]> = {
  outcome_reason_not_interested: [
    "Too costly",
    "Chose another company",
    "Not required now",
    "Family decision pending",
    "Other",
  ],
  outcome_reason_not_eligible: [
    "Rented house",
    "Under construction",
    "Bill too low",
    "Roof not suitable",
    "Outside service area",
    "Other",
  ],
  lead_source: [
    "Raya",
    "VL",
    "Inbound",
    "Whatsapp",
    "MetaAdvt",
    "FE",
    "Website",
    "CP",
    "Interakt",
    "Employee",
    "Missed inbound call",
  ],
  segment: ["Residential", "C&I", "RWA"],
  time_slot: ["10AM-12PM", "12PM-2PM", "2PM-4PM", "4PM-6PM"],
};

async function main() {
  await db.insert(users).values(USERS).onConflictDoNothing();
  // Development logins: every seeded user gets SEED_PASSWORD (only where no password is set yet).
  const seedPassword = process.env.SEED_PASSWORD;
  if (seedPassword) {
    const hash = await bcrypt.hash(seedPassword, 10);
    await db.update(users).set({ passwordHash: hash }).where(isNull(users.passwordHash));
  }
  await db.insert(states).values({ name: "Maharashtra", code: "MH" }).onConflictDoNothing();
  const [mh] = await db.select({ id: states.id }).from(states).where(eq(states.code, "MH"));
  await db
    .insert(districts)
    .values(DISTRICTS.map((name) => ({ stateId: mh.id, name, aliases: ALIASES[name] ?? [] })))
    .onConflictDoNothing();
  await db
    .insert(lookupValues)
    .values(Object.entries(LOOKUPS).flatMap(([list, vals]) => vals.map((value, i) => ({ list, value, sortOrder: i }))))
    .onConflictDoNothing();

  const [u, d, st] = await Promise.all([db.$count(users), db.$count(districts), db.$count(states)]);
  console.log(`Seeded: ${u} users, ${st} states, ${d} districts`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
