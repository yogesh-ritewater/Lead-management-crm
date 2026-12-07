// Tests the Google Sheet sync against a fake Google API (no real sheet is touched).
// Run: npx tsx --conditions=react-server scripts/dev/sheet-sync-test.ts <importId>
// Leaves the database as it found it: the notes it adds are removed and the batch's sync fields restored.
import "dotenv/config";
import { generateKeyPairSync } from "node:crypto";
import { and, eq, like } from "drizzle-orm";
import { db, imports, leadEvents, leads } from "@/db";

const importId = Number(process.argv[2]);
const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL = "test@fake.iam.gserviceaccount.com";
process.env.GOOGLE_PRIVATE_KEY = privateKey.export({ type: "pkcs8", format: "pem" }).toString().replace(/\n/g, "\n");
process.env.GOOGLE_SHEET_ID = "fake-sheet";
process.env.GOOGLE_SHEET_TAB = "RS Maha Leads";

// ---------- fake Google ----------
let sheet: unknown[][] = [];
let appends = 0;
let deny = false;
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  const u = String(url);
  if (u.startsWith("https://oauth2.googleapis.com/token")) {
    const a = new URLSearchParams(String(init?.body)).get("assertion") ?? "";
    return a.split(".").length === 3 ? json({ access_token: "tok", expires_in: 3600 }) : json({ error_description: "bad jwt" }, 400);
  }
  if (deny) return json({ error: { message: "The caller does not have permission" } }, 403);
  const path = decodeURIComponent(u.split("/spreadsheets/fake-sheet")[1]);
  if (path.startsWith("/values/'RS Maha Leads'!I:I")) return json({ values: [sheet.map((r) => r[8] ?? "")] });
  if (path.startsWith("/values/'RS Maha Leads'!A:M:append")) {
    await new Promise((r) => setTimeout(r, 50));
    const rows = (JSON.parse(String(init?.body)) as { values: unknown[][] }).values;
    const first = sheet.length + 1;
    sheet.push(...rows);
    appends++;
    return json({ updates: { updatedRange: `'RS Maha Leads'!A${first}:M${sheet.length}` } });
  }
  return json({ error: { message: `unexpected ${path}` } }, 400);
}) as typeof fetch;

const check = (ok: boolean, what: string) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}`);
  if (!ok) process.exitCode = 1;
};

async function main() {
  const { syncImport } = await import("@/lib/gsheet/sync");
  const [before] = await db.select().from(imports).where(eq(imports.id, importId));
  const batchLeads = await db.select({ id: leads.id, mobile: leads.mobile }).from(leads).where(eq(leads.importId, importId));
  const reset = () =>
    db.update(imports).set({ sheetSyncedAt: null, sheetSyncStartedAt: null, sheetRows: null }).where(eq(imports.id, importId));
  const cleanNotes = () =>
    db.delete(leadEvents).where(and(like(leadEvents.newValue, 'Added to the Google Sheet "RS Maha Leads"%'), eq(leadEvents.type, "edited")));
  try {
    // The sheet already has 3 rows: header, and two of the batch's numbers (one with +91 and a second number).
    sheet = [["Lead ID", "", "", "", "", "", "", "", "MOBILE"], ["RS-1", "", "", "", "", "", "", "", `+91 ${batchLeads[0].mobile}`], ["RS-2", "", "", "", "", "", "", "", `9999999999 / ${batchLeads[1].mobile}`]];
    await reset();

    const r1 = await syncImport(importId, null);
    check(r1.ok && r1.written === batchLeads.length - 2 && r1.alreadyInSheet === 2, `first sync adds ${batchLeads.length - 2}, skips the 2 already in the sheet (${JSON.stringify(r1)})`);
    check(sheet.length === 3 + batchLeads.length - 2, "rows appended under the last row");
    const row = sheet[3] as unknown[];
    check(row.length === 13 && /^\d{2}-\d{2}-\d{4}$/.test(String(row[1])) && /^[6-9]\d{9}/.test(String(row[8])), `row layout A:M ok: ${JSON.stringify(row)}`);
    const notes = await db.select({ v: leadEvents.newValue }).from(leadEvents).where(like(leadEvents.newValue, 'Added to the Google Sheet "RS Maha Leads"%'));
    check(notes.length === batchLeads.length - 2 && notes.some((n) => n.v?.endsWith("row 4")), "each added lead gets a history note with its row");

    const r2 = await syncImport(importId, null);
    check(!r2.ok && appends === 1, `second click is refused: ${r2.ok ? "" : r2.error}`);

    // Two clicks at the same moment: only one writes.
    await reset();
    await cleanNotes();
    const sheetBefore = sheet.length;
    const [a, b] = await Promise.all([syncImport(importId, null), syncImport(importId, null)]);
    check([a, b].filter((x) => x.ok).length === 1 && appends === 1 && sheet.length === sheetBefore, "two at once: one runs, and it adds nothing (all already in the sheet)");

    // Google refuses: the batch stays unsynced with the reason, and can be tried again.
    await reset();
    deny = true;
    const r3 = await syncImport(importId, null);
    const [after] = await db.select().from(imports).where(eq(imports.id, importId));
    check(!r3.ok && !after.sheetSyncedAt && !after.sheetSyncStartedAt && !!after.sheetRows?.startsWith("Failed: Google Sheet refused access"), `403 is reported and the batch can be retried: ${after.sheetRows}`);
    deny = false;
    const r4 = await syncImport(importId, null);
    check(r4.ok, "retry after the error works");
  } finally {
    await cleanNotes();
    await db.update(imports).set({ sheetSyncedAt: before.sheetSyncedAt, sheetSyncStartedAt: before.sheetSyncStartedAt, sheetRows: before.sheetRows }).where(eq(imports.id, importId));
    console.log("Database restored.");
    process.exit();
  }
}
main();
