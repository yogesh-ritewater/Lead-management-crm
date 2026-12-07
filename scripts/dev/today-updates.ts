// Builds an Excel file of each telecaller's sheet updates for one day ("Called on" = that day),
// one tab per telecaller plus a summary. Reads a downloaded copy of "RS Maha Leads".
// Run: npx tsx scripts/dev/today-updates.ts <sheet.xlsx> [YYYY-MM-DD]
import ExcelJS from "exceljs";
import path from "node:path";

const p = (x: number) => String(x).padStart(2, "0");
function shown(v: unknown, fmt: string): string {
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return "";
    const f = fmt.toLowerCase().replace(/"/g, "");
    if (/h/.test(f) && !/[dy]/.test(f)) { const h = v.getUTCHours(); return `${h % 12 || 12}:${p(v.getUTCMinutes())} ${h < 12 ? "AM" : "PM"}`; }
    if (/^m{1,2}[-/.]d/.test(f)) return `${p(v.getUTCMonth() + 1)}-${p(v.getUTCDate())}-${v.getUTCFullYear()}`; // shown month-first, meant day-first
    return `${p(v.getUTCDate())}-${p(v.getUTCMonth() + 1)}-${v.getUTCFullYear()}`;
  }
  if (v && typeof v === "object") return String((v as { text?: string; result?: unknown }).text ?? (v as { result?: unknown }).result ?? "");
  return String(v ?? "").trim();
}
function day(s: string): string {
  const m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (!m) return "";
  const y = +m[3] < 100 ? 2000 + +m[3] : +m[3];
  return `${y}-${p(+m[2])}-${p(+m[1])}`;
}

(async () => {
  const file = process.argv[2];
  const want = process.argv[3] ?? new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const ws = wb.getWorksheet("RS Maha Leads") ?? wb.worksheets[0];
  let header: string[] = [], headerRow = 0;
  const byTc = new Map<string, string[][]>();
  ws.eachRow((row, n) => {
    const vals: string[] = [];
    for (let c = 1; c <= 23; c++) { const cell = row.getCell(c); vals.push(shown(cell.value, cell.numFmt ?? "")); }
    if (!headerRow) { if (/mobile/i.test(vals[8])) { header = vals; headerRow = n; } return; }
    if (day(vals[13]) !== want) return;
    const tc = vals[14] || "(no name)";
    const key = tc.trim().replace(/\s+/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
    if (!byTc.has(key)) byTc.set(key, []);
    byTc.get(key)!.push([String(n), ...vals]);
  });

  const out = new ExcelJS.Workbook();
  const cols = ["Sheet row", ...header.map((h, i) => h || (i === 1 ? "Lead date" : `Column ${String.fromCharCode(65 + i)}`))];
  const keep = [0, 1, 2, 3, 6, 9, 10, 14, 16, 18, 19, 20, 21, 22, 23]; // row, A,B,C,F,I,J,N,P,R,S,T,U,V,W
  const blue = { type: "pattern", pattern: "solid", fgColor: { argb: "FF003A5C" } } as const;
  const order = [...byTc].sort((a, b) => b[1].length - a[1].length);

  const sum = out.addWorksheet("Summary");
  sum.addRow([`Sheet updates for ${want.split("-").reverse().join("-")}`]).font = { bold: true, size: 14 };
  sum.addRow([]);
  const sh = sum.addRow(["Telecaller", "Leads updated", "Appointment Fixed", "Interested - Call Later", "Lost / Not Interested", "Already Installed", "Still Assigned (no answer, busy, etc.)", "Stage left blank"]);
  sh.eachCell((c) => { c.font = { bold: true, color: { argb: "FFFFFFFF" } }; c.fill = blue; });
  for (const [tc, rows] of order) {
    const st = (s: string) => rows.filter((r) => r[16].toLowerCase().startsWith(s)).length;
    const a = st("appointment fixed"), i = st("interested - call later"), l = st("lost"), s = st("assigned"), ai = st("already installed"), bl = rows.filter((r) => !r[16]).length;
    sum.addRow([tc, rows.length, a, i, l, ai, s, bl]);
  }
  const tot = sum.addRow(["Total", order.reduce((s, [, r]) => s + r.length, 0)]);
  tot.font = { bold: true };
  sum.columns.forEach((c, i) => (c.width = i ? 22 : 18));

  for (const [tc, rows] of order) {
    const t = out.addWorksheet(`${tc} (${rows.length})`.slice(0, 31));
    const h = t.addRow(keep.map((k) => cols[k]));
    h.eachCell((c) => { c.font = { bold: true, color: { argb: "FFFFFFFF" } }; c.fill = blue; c.alignment = { wrapText: true, vertical: "middle" }; });
    for (const r of rows) t.addRow(keep.map((k) => (k === 0 ? Number(r[0]) : r[k])));
    t.views = [{ state: "frozen", ySplit: 1 }];
    t.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: keep.length } };
    keep.forEach((k, i) => (t.getColumn(i + 1).width = k === 21 ? 50 : k === 6 ? 24 : 14));
    t.getColumn(keep.indexOf(21) + 1).alignment = { wrapText: true, vertical: "top" };
  }
  const name = path.resolve("migration-output", `telecaller_updates_${want}.xlsx`);
  await out.xlsx.writeFile(name);
  console.log("header:", JSON.stringify(keep.map((k) => cols[k])));
  for (const [tc, rows] of order) console.log(tc.padEnd(14), rows.length);
  console.log(name);
})();
