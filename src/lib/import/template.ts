// Builds the Master Lead template (.xlsx) for Import leads → Download template, fresh from the database,
// so its State list and each state's district list always match Settings → States and districts.
// In the sheet, picking a State limits the District dropdown to that state's districts.
import ExcelJS from "exceljs";
import { asc, eq } from "drizzle-orm";
import { db, districts, states } from "@/db";

const ROWS = 10001; // dropdowns and checks cover rows 2..ROWS
const TEAL = "FF0E7490"; // required columns
const NAVY = "FF0B3C5D";
const GRAY = "FF64748B"; // not read by the CRM yet
const BORDER = { style: "thin" as const, color: { argb: "FFCBD5E1" } };

const COLUMNS: { header: string; width: number; fill: string; text?: boolean }[] = [
  { header: "Lead Date", width: 13, fill: TEAL, text: true },
  { header: "Lead Source", width: 13, fill: TEAL },
  { header: "Priority", width: 12, fill: NAVY },
  { header: "WA Status", width: 12, fill: NAVY },
  { header: "Consumer Name", width: 24, fill: NAVY },
  { header: "Electricity Consumer No", width: 22, fill: NAVY, text: true },
  { header: "First Name", width: 14, fill: NAVY },
  { header: "MOBILE", width: 16, fill: TEAL, text: true },
  { header: "State", width: 16, fill: NAVY },
  { header: "District", width: 24, fill: NAVY },
  { header: "Address", width: 34, fill: NAVY },
  { header: "Units", width: 9, fill: NAVY },
  { header: "Bill Amt (₹)", width: 12, fill: NAVY },
  { header: "Transcript", width: 60, fill: GRAY },
];
const col = (header: string) => String.fromCharCode(65 + COLUMNS.findIndex((c) => c.header === header));

const SOURCES = ["Raya", "VL", "Whatsapp", "FE", "CP", "Website", "MetaAdvt", "Inbound", "Interakt", "Employee"];
const PRIORITIES = ["HOT", "WARM", "INTERESTED", "LOW"];
const WA = ["Yes", "No", "WA Sent", "Consented", "Pending"];

const EXAMPLES: (string | null)[][] = [
  ["08-12-2026", "Raya", "WARM", "Yes", "Mahadeorao Thakre", null, "Mahadeorao", "9561512924", "Maharashtra", "Nagpur", "Hingna", "320", "4294", "Agent: Namaskar, Rite Solar... Customer: Haan, bill 4000 aata hai, details bhejo."],
  ["08-12-2026", "VL", "WARM", null, "Sunita Patil", null, "Sunita", "9876543210 / 9123456789", "Maharashtra", "Pune", "Hadapsar", null, "3000", "Caller asked about subsidy for 3 kW; wants a callback in the evening."],
  ["08-12-2026", "Whatsapp", null, "Yes", "Amit Jadhav", null, "Amit", "9822001122", "Maharashtra", "Nashik"],
  ["08-12-2026", "MetaAdvt", null, null, "Priya Deshmukh", null, "Priya", "9011223344", "Maharashtra", "Thane", "Navi Mumbai", null, "2500"],
  ["08-12-2026", "Website", null, null, "Rahul Kulkarni", "170012345678", "Rahul", "8899776655", "Maharashtra", "Kolhapur", "Rajarampuri", "250", "2800"],
  ["08-12-2026", "FE", "HOT", null, "Sanjay More", null, "Sanjay", "7020304050", "Madhya Pradesh", "Indore"],
  ["08-12-2026", "CP", null, null, "Meena Shinde", null, "Meena", "9765432100", "Bihar", "Patna", "Danapur"],
];

function rules(stateNames: string[]): (string | null)[][] {
  const list = stateNames.join(", ");
  return [
    ["Rite Solar — Master Lead Sheet: rules"],
    ["What this is", "One standard layout for leads from every platform. Fill the 'Master Leads' tab only, then upload it in the CRM: Import leads → Lead file → Check file."],
    ["Blue headers", "Required: Lead Date, Lead Source, MOBILE. Every other column may be blank."],
    [],
    ["Columns"],
    ["Lead Date", "REQUIRED. Date the lead came in. Format dd-mm-yyyy (e.g. 08-12-2026)."],
    ["Lead Source", `REQUIRED. Pick from the list: ${SOURCES.join(", ")}.`],
    ["Priority", "HOT / WARM / INTERESTED / LOW, or blank. No emojis."],
    ["WA Status", "Yes / No / WA Sent / Consented / Pending, or blank."],
    ["Consumer Name", "Full name as given. Proper case."],
    ["Electricity Consumer No", "Electricity board consumer number, digits only. Keep as text."],
    ["First Name", "First word of Consumer Name."],
    ["MOBILE", "REQUIRED. 10 digits, starts 6-9. No +91, 0, spaces. Two numbers: 98xxxxxxxx / 97xxxxxxxx."],
    ["State", `Pick from the list: ${list}. Blank → the state chosen on the Import page; with All states chosen there, every row needs its State.`],
    ["District", "Pick from the list: it shows the districts of the row's State (pick the State first). City/taluka → its district."],
    ["Address", "Village / city / full address as given."],
    ["Units", "Monthly units (kWh), number only."],
    ["Bill Amt (₹)", "Monthly bill in rupees, number only (no ₹ or commas)."],
    ["Transcript", "Raya / VL only: the AI call transcript (or its summary), as one cell. Blank for other sources. Not read by the CRM yet — kept for later."],
    [],
    ["Source → Lead Source value and which rows to keep"],
    ["Raya", "Lead Source = Raya. Keep: positive sentiment, conversation completed, WhatsApp sent, or callback asked. Drop only unanswered calls / calls with none of these. Priority = WARM if positive or callback."],
    ["VL (VocalLabs)", "Lead Source = VL (inbound missed-call line = Inbound). Keep everyone except user_interest = false (electricity-board calls, wrong numbers). Priority = WARM if interested."],
    ["WhatsApp", "Lead Source = Whatsapp. Every chat is a lead. If the chat came from a Meta lead form → MetaAdvt."],
    ["Meta", "Lead Source = MetaAdvt. Every form fill is a lead. Meta numbers often look like 'p:+91…' or '+1 98…' — clean to 10 digits."],
    ["Website", "Lead Source = Website. Every enquiry is a lead."],
    ["FE", "Lead Source = FE (field expert leads). Every row is a lead."],
    ["CP", "Lead Source = CP (channel partner). Every row is a lead."],
    ["Transcript", "Raya and VL: copy the call transcript into the Transcript column (one cell; keep the speaker labels, join turns with a new line). Very long ones: cut at 30,000 characters (Excel's cell limit is 32,767). Gray header = not read by the CRM yet."],
    ["Golden rule", "Never drop a positive lead. A few negative ones getting in is fine."],
    [],
    ["Cleaning"],
    ["Mobile", "Remove +91, 91, leading 0, spaces, dashes. Must be 10 digits starting 6–9. Two valid numbers in one cell → 'first / second'. Can't be read → keep the row and write the number exactly as given (the CRM keeps it under Leads → Needs a number). Never write it as 9.88E+09."],
    ["Company numbers", "Drop rows whose only number is 9228136699, 9240292840 or 9228131474 (our own numbers)."],
    ["Duplicates", "Same mobile twice across all files → keep ONE row: the earliest Lead Date, and fill its blanks (name, district, bill…) from the other rows. Highest priority wins (HOT > WARM > INTERESTED > LOW)."],
    ["State / District", "Use the names on the Lists tab. 'Pune District' → Pune, 'Aurangabad' (Maharashtra) → Chhatrapati Sambhajinagar, 'Ahmednagar' → Ahilyanagar, 'Osmanabad' → Dharashiv, 'Navi Mumbai' → Thane. City/taluka → its district. Unknown → write the place as given."],
    ["Dates", "dd-mm-yyyy. If a file has date + time, keep only the date. No date in the file → the file's export date."],
    ["Names", "Proper case ('RAMESH PATIL' → 'Ramesh Patil'). Drop junk like '.', 'NA', 'test', emojis."],
    ["Bill / Units", "Numbers only: '₹ 4,250' → 4250. '3k' → 3000. Ranges like '2000-3000' → 2500."],
    ["Sort", "Lead Date oldest first, then Lead Source."],
  ];
}

function headerRow(ws: ExcelJS.Worksheet, rowNo: number) {
  const r = ws.getRow(rowNo);
  COLUMNS.forEach((c, i) => {
    const cell = r.getCell(i + 1);
    cell.value = c.header;
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: c.fill } };
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    cell.border = { left: BORDER, right: BORDER, top: BORDER, bottom: BORDER };
  });
  r.height = 32;
}

const listCol = (n: number) => {
  let s = "";
  for (n += 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};

export async function buildLeadTemplate(): Promise<Buffer> {
  const st = await db
    .select({ id: states.id, code: states.code, name: states.name })
    .from(states)
    .where(eq(states.isActive, true))
    .orderBy(asc(states.id));
  const ds = await db.select({ name: districts.name, stateId: districts.stateId }).from(districts).orderBy(asc(districts.name));
  const byState = st.map((s) => ({ ...s, districts: ds.filter((d) => d.stateId === s.id).map((d) => d.name) }));

  const wb = new ExcelJS.Workbook();
  wb.creator = "Rite Solar Lead CRM";
  const master = wb.addWorksheet("Master Leads", { views: [{ state: "frozen", ySplit: 1 }] });
  const rulesWs = wb.addWorksheet("Rules");
  const example = wb.addWorksheet("Example");
  const lists = wb.addWorksheet("Lists");

  // Lists: fixed lists in A–C; states (name, code) in E–F; one district column per state from H on,
  // each named D_<code> so the District dropdown can switch with INDIRECT.
  const fixed: [string, string[]][] = [["Lead Source", SOURCES], ["Priority", PRIORITIES], ["WA Status", WA]];
  fixed.forEach(([h, vals], i) => {
    lists.getCell(1, i + 1).value = h;
    vals.forEach((v, j) => (lists.getCell(j + 2, i + 1).value = v));
  });
  lists.getCell("E1").value = "State";
  lists.getCell("F1").value = "Code";
  byState.forEach((s, j) => {
    lists.getCell(j + 2, 5).value = s.name;
    lists.getCell(j + 2, 6).value = s.code;
  });
  byState.forEach((s, i) => {
    const c = 8 + i; // H, I, J…
    lists.getCell(1, c).value = `${s.name} districts`;
    s.districts.forEach((d, j) => (lists.getCell(j + 2, c).value = d));
    const L = listCol(c - 1);
    wb.definedNames.add(`Lists!$${L}$2:$${L}$${Math.max(2, s.districts.length + 1)}`, `D_${s.code}`);
  });
  // Every district of every state, for rows with no State picked.
  const allCol = 8 + byState.length;
  const all = [...new Set(ds.filter((d) => byState.some((s) => s.id === d.stateId)).map((d) => d.name))].sort();
  lists.getCell(1, allCol).value = "All districts";
  all.forEach((d, j) => (lists.getCell(j + 2, allCol).value = d));
  const AL = listCol(allCol - 1);
  wb.definedNames.add(`Lists!$${AL}$2:$${AL}$${all.length + 1}`, "D_ALL");
  lists.getRow(1).font = { bold: true };
  lists.columns.forEach((c) => (c.width = 26));
  lists.getColumn(6).width = 8;

  // Master Leads: headers, text columns, dropdowns and checks.
  headerRow(master, 1);
  COLUMNS.forEach((c, i) => {
    const column = master.getColumn(i + 1);
    column.width = c.width;
    if (c.text) column.numFmt = "@";
  });
  master.autoFilter = { from: "A1", to: `${col("Transcript")}1` };
  const pick = (formula: string, strict: boolean) => ({
    type: "list" as const,
    allowBlank: true,
    formulae: [formula],
    showErrorMessage: strict,
    errorTitle: "Not in the list",
    error: "Pick a value from the list (see the Lists tab).",
  });
  const S = col("State");
  const stateRange = `Lists!$E$2:$F$${byState.length + 1}`;
  // ExcelJS accepts a range here ("B2:B10001") and writes one rule for it; its types don't list dataValidations.
  const dv = (master as unknown as { dataValidations: { add: (address: string, v: ExcelJS.DataValidation) => void } }).dataValidations;
  dv.add(`B2:B${ROWS}`, pick(`Lists!$A$2:$A$${SOURCES.length + 1}`, true));
  dv.add(`C2:C${ROWS}`, pick(`Lists!$B$2:$B$${PRIORITIES.length + 1}`, true));
  dv.add(`D2:D${ROWS}`, pick(`Lists!$C$2:$C$${WA.length + 1}`, true));
  dv.add(`${S}2:${S}${ROWS}`, pick(`Lists!$E$2:$E$${byState.length + 1}`, true));
  dv.add(
    `${col("District")}2:${col("District")}${ROWS}`,
    pick(`INDIRECT(IF($${S}2="","D_ALL","D_"&VLOOKUP($${S}2,${stateRange},2,FALSE)))`, false),
  );
  const M = col("MOBILE");
  dv.add(`${M}2:${M}${ROWS}`, {
    type: "custom",
    allowBlank: false,
    formulae: [`OR(${M}2="",AND(LEN(${M}2)=10,ISNUMBER(--${M}2),LEFT(${M}2)>="6"),ISNUMBER(SEARCH("/",${M}2)))`],
    showErrorMessage: true,
    errorTitle: "Mobile",
    error: "10 digits starting 6-9, no +91 / 0 / spaces. Two numbers: 98xxxxxxxx / 97xxxxxxxx",
  });
  for (const h of ["Units", "Bill Amt (₹)"]) {
    const c = col(h);
    dv.add(`${c}2:${c}${ROWS}`, {
      type: "decimal",
      operator: "greaterThanOrEqual",
      allowBlank: true,
      formulae: [0],
      showErrorMessage: true,
      error: "Number only (no ₹, commas or text).",
    });
  }

  // Rules
  rules(byState.map((s) => s.name)).forEach((r, i) => {
    const row = rulesWs.getRow(i + 1);
    row.values = r;
    if (r[0]) row.getCell(1).font = r.length === 1 ? { bold: true, size: 13, color: { argb: NAVY } } : { bold: true };
    row.getCell(2).alignment = { vertical: "top", wrapText: true };
    row.getCell(1).alignment = { vertical: "top" };
  });
  rulesWs.getColumn(1).width = 26;
  rulesWs.getColumn(2).width = 110;

  // Example
  example.getCell("A1").value = "Example rows only — do not upload this tab. Fill the 'Master Leads' tab.";
  example.getCell("A1").font = { italic: true, color: { argb: "FFB45309" } };
  headerRow(example, 2);
  EXAMPLES.forEach((r, i) => (example.getRow(i + 3).values = r));
  COLUMNS.forEach((c, i) => (example.getColumn(i + 1).width = c.width));

  return Buffer.from(await wb.xlsx.writeBuffer());
}
