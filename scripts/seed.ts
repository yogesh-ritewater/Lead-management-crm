// Seeds a development database: users, the 36 Maharashtra districts, dropdown lists
// and 200 made-up leads. Safe to re-run: existing rows are left alone.
// Run: npm run db:seed
import "dotenv/config";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import bcrypt from "bcryptjs";
import { isNull } from "drizzle-orm";
import * as schema from "../src/db/schema";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const db = drizzle(pool, { schema });
const { users, districts, lookupValues, leads } = schema;

const USERS: (typeof users.$inferInsert)[] = [
  { name: "Vinay", email: "admin@example.com", role: "admin" },
  { name: "Calling Manager", email: "manager@example.com", role: "manager" },
  ...["Naina", "Shivani", "Pallavi", "Anushree", "Bharti"].map((name) => ({
    name,
    email: `${name.toLowerCase()}@example.com`,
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

// Small deterministic random generator so every seed gives the same sample data.
let s = 42;
const rnd = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296;
const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)];

async function main() {
  await db.insert(users).values(USERS).onConflictDoNothing();
  // Development logins: every seeded user gets SEED_PASSWORD (only where no password is set yet).
  const seedPassword = process.env.SEED_PASSWORD;
  if (seedPassword) {
    const hash = await bcrypt.hash(seedPassword, 10);
    await db.update(users).set({ passwordHash: hash }).where(isNull(users.passwordHash));
  }
  await db
    .insert(districts)
    .values(DISTRICTS.map((name) => ({ name, aliases: ALIASES[name] ?? [] })))
    .onConflictDoNothing();
  await db
    .insert(lookupValues)
    .values(Object.entries(LOOKUPS).flatMap(([list, vals]) => vals.map((value, i) => ({ list, value, sortOrder: i }))))
    .onConflictDoNothing();

  const dist = await db.select({ id: districts.id }).from(districts);
  const FIRST = ["Rakesh", "Sunita", "Amit", "Priya", "Sanjay", "Meena", "Vijay", "Kavita", "Rahul", "Anita"];
  const LAST = ["Patil", "Jadhav", "Shinde", "Kulkarni", "Deshmukh", "Pawar", "More", "Joshi"];
  const now = new Date();
  const sample = Array.from({ length: 200 }, (_, i) => {
    const first = pick(FIRST);
    const leadDate = new Date(now.getTime() - Math.floor(rnd() * 30) * 86400000);
    return {
      mobile: `9${String(100000000 + i * 4999).padStart(9, "0")}`, // made-up numbers
      firstName: first,
      consumerName: `${first} ${pick(LAST)}`,
      districtId: pick(dist).id,
      units: String(100 + Math.floor(rnd() * 900)),
      billAmount: String(1000 + Math.floor(rnd() * 14000)),
      leadSource: pick(LOOKUPS.lead_source),
      leadDate: leadDate.toISOString().slice(0, 10),
      status: "New" as const,
      nextCallAt: now, // open leads must have a next call date
    };
  });
  await db.insert(leads).values(sample).onConflictDoNothing();

  const [u, d, l] = await Promise.all([db.$count(users), db.$count(districts), db.$count(leads)]);
  console.log(`Seeded: ${u} users, ${d} districts, ${l} leads`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
