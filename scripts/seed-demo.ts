// Demo data for trying the week-3 screens. Development only; every name and number is made up.
// Adds 3,000 unassigned leads and gives each telecaller a realistic list for "today":
// carried-over callbacks, callbacks due today, an appointment to confirm, leads left from yesterday,
// and yesterday's call count (Pallavi made 80 of 150; Bharti's callbacks fill her 150).
// Run once after db:seed: npm run db:seed:demo  (it refuses to run twice)
import "dotenv/config";
import { drizzle } from "drizzle-orm/node-postgres";
import { eq, like } from "drizzle-orm";
import { Pool } from "pg";
import * as schema from "../src/db/schema";
import { addWorkDays, istDate, istDayStart } from "../src/lib/day";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const db = drizzle(pool, { schema });
const { users, leads, districts, calls, appointments } = schema;

let s = 7;
const rnd = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296;
const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)];
const FIRST = [
  "Rakesh",
  "Sunita",
  "Amit",
  "Priya",
  "Sanjay",
  "Meena",
  "Vijay",
  "Kavita",
  "Rahul",
  "Anita",
  "Ganesh",
  "Pooja",
];
const LAST = ["Patil", "Jadhav", "Shinde", "Kulkarni", "Deshmukh", "Pawar", "More", "Joshi", "Gaikwad"];
const SOURCES = ["Raya", "Raya", "Raya", "VL", "VL", "Inbound", "Whatsapp", "MetaAdvt"];
let mob = 8000000000;
const DAY = 86400000;

async function main() {
  if ((await db.$count(leads, like(leads.mobile, "80%"))) > 0) {
    console.log("Demo data is already loaded. Nothing to do.");
    return;
  }
  // Demo leads go into one state, spread over its districts.
  const dist = (await db.select({ id: districts.id, stateId: districts.stateId }).from(districts)).filter((d, _, all) => d.stateId === all[0].stateId);
  const stateId = dist[0].stateId;
  const tcs = await db.select().from(users).where(eq(users.role, "telecaller"));
  const today = istDate();
  const yesterday = addWorkDays(today, -1);
  const tomorrow = addWorkDays(today, 1);
  const todayStart = istDayStart(today);
  const yStart = istDayStart(yesterday);

  const lead = (extra: Partial<typeof leads.$inferInsert>, daysAgo = Math.floor(rnd() * 60)) => {
    const first = pick(FIRST);
    return {
      stateId,
      mobile: String(mob++),
      firstName: first,
      consumerName: `${first} ${pick(LAST)}`,
      districtId: pick(dist).id,
      units: String(100 + Math.floor(rnd() * 900)),
      billAmount: String(1000 + Math.floor(rnd() * 14000)),
      leadSource: pick(SOURCES),
      leadDate: new Date(Date.now() - daysAgo * DAY).toISOString().slice(0, 10),
      status: "New" as const,
      nextCallAt: new Date(),
      ...extra,
    };
  };

  // 3,000 unassigned leads waiting for "Assign today".
  const pool3k = Array.from({ length: 3000 }, () => lead({}));
  for (let i = 0; i < pool3k.length; i += 1000) await db.insert(leads).values(pool3k.slice(i, i + 1000));

  // Per telecaller: [overdue, due today, left from yesterday, yesterday's calls]
  const plan: Record<string, [number, number, number, number]> = {
    Naina: [12, 30, 0, 150],
    Shivani: [10, 30, 5, 145],
    Pallavi: [44, 31, 70, 80],
    Anushree: [14, 30, 16, 134],
    Bharti: [70, 92, 21, 129],
  };

  for (const t of tcs) {
    const [over, due, left, madeYesterday] = plan[t.name] ?? [10, 20, 10, 150];
    const rows = [
      ...Array.from({ length: over }, () =>
        lead({
          ownerId: t.id,
          assignedAt: new Date(yStart.getTime() - 5 * DAY),
          status: "Callback scheduled",
          attempts: 1,
          lastOutcome: "Call back later",
          lastCalledAt: new Date(yStart.getTime() - 4 * DAY),
          nextCallAt: new Date(yStart.getTime() + 11 * 3600000 - Math.floor(rnd() * 3) * DAY),
        }),
      ),
      ...Array.from({ length: due }, () =>
        lead({
          ownerId: t.id,
          assignedAt: new Date(yStart.getTime() - 3 * DAY),
          status: "In progress",
          attempts: 1,
          lastOutcome: pick(["No answer", "Busy", "Switched off"] as const),
          lastCalledAt: new Date(yStart.getTime() + 12 * 3600000),
          nextCallAt: new Date(todayStart.getTime() + (10 + Math.floor(rnd() * 8)) * 3600000),
        }),
      ),
      ...Array.from({ length: left }, () =>
        lead({ ownerId: t.id, assignedAt: new Date(yStart.getTime() + 9.5 * 3600000) }, Math.floor(rnd() * 3)),
      ),
    ];
    const inserted = await db.insert(leads).values(rows).returning({ id: leads.id });

    // One appointment for tomorrow that needs confirming.
    const [appt] = await db
      .insert(leads)
      .values(
        lead({
          ownerId: t.id,
          assignedAt: yStart,
          status: "Appointment booked",
          attempts: 2,
          lastOutcome: "Appointment booked",
          lastCalledAt: yStart,
          nextCallAt: null,
        }),
      )
      .returning({ id: leads.id });
    await db.insert(appointments).values({
      leadId: appt.id,
      bookedBy: t.id,
      apptDate: tomorrow,
      timeSlot: "10AM-12PM",
      address: "Demo address",
      segment: "Residential",
    });

    // Yesterday's calls, so the "Yesterday" column shows e.g. Pallavi 80 / 150.
    const callRows = Array.from({ length: madeYesterday }, (_, i) => ({
      leadId: inserted[i % inserted.length].id,
      userId: t.id,
      calledAt: new Date(yStart.getTime() + (10 + (i % 8)) * 3600000),
      outcome: "No answer" as const,
    }));
    for (let i = 0; i < callRows.length; i += 500) await db.insert(calls).values(callRows.slice(i, i + 500));
  }
  console.log(`Demo data loaded for ${today}: 3,000 unassigned leads plus lists for ${tcs.length} telecallers.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
