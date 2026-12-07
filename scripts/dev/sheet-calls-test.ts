// Tests the calling-data update against a fake Google API (the real sheet and the database are not changed).
// Run: npx tsx --conditions=react-server scripts/dev/sheet-calls-test.ts
import "dotenv/config";
import { generateKeyPairSync } from "node:crypto";
import { eq } from "drizzle-orm";
import { calls, db, leads } from "@/db";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
process.env.GOOGLE_SERVICE_ACCOUNT_FILE = "";
process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL = "test@fake.iam.gserviceaccount.com";
process.env.GOOGLE_PRIVATE_KEY = privateKey.export({ type: "pkcs8", format: "pem" }).toString().replace(/\n/g, "\n");
process.env.GOOGLE_SHEET_ID = "fake-sheet";
process.env.GOOGLE_SHEET_TAB = "RS Maha Leads";

// Fake sheet: rows of cells by column letter.
let sheet: Record<string, string>[] = [];
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  const u = decodeURIComponent(String(url));
  if (u.startsWith("https://oauth2.googleapis.com/token")) return json({ access_token: "tok", expires_in: 3600 });
  if (u.includes("/values:batchGet")) {
    const cols = [...u.matchAll(/!([A-Z]+):\1/g)].map((m) => m[1]);
    return json({ valueRanges: cols.map((c) => ({ values: [sheet.map((r) => r[c] ?? "")] })) });
  }
  if (u.endsWith("/values:batchUpdate")) {
    const body = JSON.parse(String(init?.body)) as { data: { range: string; values: string[][] }[] };
    for (const d of body.data) {
      const [, col, row] = d.range.match(/!([A-Z]+)(\d+)$/)!;
      sheet[Number(row) - 1][col] = d.values[0][0];
    }
    return json({ totalUpdatedCells: body.data.length });
  }
  return json({ error: { message: `unexpected ${u}` } }, 400);
}) as typeof fetch;

const check = (ok: boolean, what: string) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}`);
  if (!ok) process.exitCode = 1;
};

async function main() {
  const { planCallUpdates, applyCallUpdates } = await import("@/lib/gsheet/calls");
  const { sheetConfig } = await import("@/lib/gsheet/client");
  const c = sheetConfig()!;
  const [call] = await db.select().from(calls).limit(1);
  const [lead] = await db.select().from(leads).where(eq(leads.id, call.leadId));
  const header = { I: "MOBILE", N: "Date of Calling", O: "Telecaller Name", P: "Pipeline Stage", U: "Followup Date", V: "Telecaller Remarks" };
  const other = { I: "9000000001", P: "Assigned", V: "keep me" };

  // 1. Lead's row moved (not at its saved sheet_row): found by mobile; old remarks kept, CRM call appended.
  sheet = [{}, {}, header, other, { I: `+91 ${lead.mobile}`, N: "01-12-2026", O: "Naina", P: "Interested - Call Later", V: "old sheet remark" }];
  let plan = await planCallUpdates(c, null);
  await applyCallUpdates(c, plan);
  const r = sheet[4];
  console.log("  row after:", JSON.stringify(r));
  check(plan.changes.every((x) => x.row === 5), "row found by mobile number, not by the saved row number");
  check(r.V.startsWith("old sheet remark | ") && r.V.includes(call.outcome), "remarks appended after the sheet's own text");
  check(/^\d{2}-\d{2}-\d{4}$/.test(r.N) && r.N !== "01-12-2026", "Date of Calling set to the CRM call day");
  check(JSON.stringify(sheet[3]) === JSON.stringify(other), "other rows untouched");

  // 2. Running again changes nothing (no doubled remarks).
  plan = await planCallUpdates(c, null);
  check(plan.changes.length === 0, `second run has nothing to change (${plan.changes.length})`);

  // 3. A stage set by the field team is kept.
  sheet[4].P = "Survey Done";
  plan = await planCallUpdates(c, null);
  check(!plan.changes.some((x) => x.col === "P"), "Survey Done is not overwritten");

  // 4. Number on two rows and neither is the saved row: skipped, nothing written.
  sheet = [{}, {}, header, { I: lead.mobile! }, { I: lead.mobile! }];
  plan = await planCallUpdates(c, null);
  check(plan.changes.length === 0 && plan.skipped[0]?.reason.startsWith("Number is on 2 sheet rows"), `ambiguous number skipped: ${plan.skipped[0]?.reason}`);

  // 5. Not in the sheet: skipped.
  sheet = [{}, {}, header, other];
  plan = await planCallUpdates(c, null);
  check(plan.skipped[0]?.reason === "Not in the sheet", "lead missing from the sheet is skipped");

  // 6. --since after the call: nothing.
  plan = await planCallUpdates(c, "2099-01-01");
  check(plan.leads === 0, "--since filters by call day");
  process.exit();
}
main();
