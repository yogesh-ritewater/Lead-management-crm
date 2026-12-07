// Dev check: how long the telecaller queue takes to load (spec 11: under 2 seconds).
// Run: npx tsx --conditions=react-server scripts/dev/queue-speed.ts
import "dotenv/config";
import { eq } from "drizzle-orm";
import { db, users } from "@/db";
import { istDate } from "@/lib/day";
import { getQueue } from "@/lib/queue/service";

async function main() {
  const tcs = await db.select({ id: users.id, name: users.name }).from(users).where(eq(users.role, "telecaller"));
  for (const t of tcs) {
    const t0 = performance.now();
    const q = await getQueue(t.id, istDate());
    console.log(`${t.name.padEnd(10)} ${String(Math.round(performance.now() - t0)).padStart(5)} ms · ${q.todaysCalls} in today's list`);
  }
}

main().finally(() => db.$client.end());
