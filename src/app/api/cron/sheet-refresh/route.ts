// Refreshes the live data from the Google Sheet "RS Maha Leads": the same work as `npm run sheet:fetch -- --apply`
// (telecallers' calls, stages and remarks from the sheet, plus rows the app doesn't have yet).
// Vercel runs it twice a day (vercel.json: 6:30 PM and 7:00 PM IST), sending "Authorization: Bearer $CRON_SECRET".
// Needs the Google service account (GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_PRIVATE_KEY, GOOGLE_SHEET_ID) in Vercel's env.
import { eq } from "drizzle-orm";
import { connection } from "next/server";
import { revalidatePath } from "next/cache";
import { db, users } from "@/db";
import { sheetConfig, sheetSetupProblem } from "@/lib/gsheet/client";
import { applyFetch, planFetch } from "@/lib/gsheet/fetch";
import { readSheetLive } from "@/lib/gsheet/rows";

export const maxDuration = 300;

export async function GET(req: Request) {
  await connection();
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`)
    return Response.json({ error: "Unauthorized" }, { status: 401 });

  const c = sheetConfig();
  if (!c) return Response.json({ ok: false, error: sheetSetupProblem() }, { status: 500 });
  try {
    const plan = await planFetch(await readSheetLive(c));
    const [admin] = await db.select({ id: users.id }).from(users).where(eq(users.role, "admin")).limit(1);
    const label = `refresh ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}`;
    const r = await applyFetch(plan, admin.id, label);
    revalidatePath("/", "layout"); // every page shows the new data on its next open
    const result = { ok: true, rows: plan.rows, updated: r.updated, added: r.added, keptCrm: plan.keptCrm.length, skipped: plan.skipped.length };
    console.log("sheet-refresh", JSON.stringify(result));
    return Response.json(result);
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    console.error("sheet-refresh failed:", error);
    return Response.json({ ok: false, error }, { status: 500 });
  }
}
