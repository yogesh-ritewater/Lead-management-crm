// Dev check: the presence calls a telecaller's lead page makes. Restores the table to empty at the end.
import "dotenv/config";
import { eq } from "drizzle-orm";
import { callerPresence, db } from "@/db";
import { clearPresence, notePresence } from "@/lib/calls/service";
async function main() {
  const show = async (t: string) => console.log(t, JSON.stringify(await db.select().from(callerPresence).where(eq(callerPresence.userId, 4))));
  await notePresence(4, 131968); await show("open A  ");
  await new Promise((r) => setTimeout(r, 1500));
  await notePresence(4, 131968); await show("ping A  ");
  await notePresence(4, 131657); await show("open B  ");
  await clearPresence(4, 131968); await show("leave A ");
  await clearPresence(4, 131657); await show("leave B ");
  await db.delete(callerPresence);
  process.exit(0);
}
main();
