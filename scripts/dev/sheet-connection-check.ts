// Read-only check of the Google Sheet sync settings: signs in and reads the sheet. Writes nothing.
// Run: npx tsx --conditions=react-server scripts/dev/sheet-connection-check.ts
import "dotenv/config";
import { existsSync } from "node:fs";
import { readColumn, sheetConfig } from "@/lib/gsheet/client";
import { readMobile } from "@/lib/import/normalize";

async function main() {
  const file = process.env.GOOGLE_SERVICE_ACCOUNT_FILE;
  if (file && !existsSync(file)) {
    console.log(`MISSING  key file ${file}: save the service account's JSON key there.`);
    process.exit(1);
  }
  const c = sheetConfig();
  if (!c) {
    console.log("MISSING  GOOGLE_* settings in .env (see .env.example).");
    process.exit(1);
  }
  console.log(`OK       service account ${c.email}`);
  console.log(`         sheet ${c.sheetId}, tab "${c.tab}"`);
  const mob = await readColumn(c, "I");
  const header = (await readColumn(c, "A")).slice(0, 3);
  const numbers = mob.filter((v) => readMobile(v).mobile).length;
  console.log(`OK       signed in and read the sheet: ${mob.length} rows, ${numbers} with a mobile number; A3 = "${header[2] ?? ""}", I3 = "${mob[2] ?? ""}"`);
  if (mob[2]?.trim().toUpperCase() !== "MOBILE") console.log(`WARNING  I3 should be "MOBILE": is GOOGLE_SHEET_TAB the right tab?`);
  console.log("Write access is not tested here (that would change the sheet). It is checked on the first sync.");
  process.exit(0);
}
main().catch((e) => {
  console.log(`FAILED   ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
