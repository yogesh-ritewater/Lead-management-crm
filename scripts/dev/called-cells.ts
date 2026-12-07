// Dev check: are the sheet's real date cells all day/month swapped (typed D-M-Y, read by Google as M-D-Y)?
import ExcelJS from "exceljs";
async function m() {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(process.argv[2]);
  const ws = wb.getWorksheet("RS Maha Leads") ?? wb.worksheets[0];
  const byCol = new Map<number, { dates: number; dayOver12: number; text: string[] }>();
  ws.eachRow((row, n) => {
    if (n < 4) return;
    row.eachCell((c, col) => {
      const v = c.value as unknown;
      if (!(v instanceof Date) || Number.isNaN(v.getTime())) return;
      const s = byCol.get(col) ?? { dates: 0, dayOver12: 0, text: [] };
      s.dates++;
      if (v.getUTCDate() > 12) { s.dayOver12++; if (s.text.length < 3) s.text.push(`${n}:${v.toISOString().slice(0, 10)} shown "${c.text}" fmt ${c.numFmt}`); }
      else if (s.text.length < 3) s.text.push(`${n}:${v.toISOString().slice(0, 10)} shown "${c.text}" fmt ${c.numFmt}`);
      byCol.set(col, s);
    });
  });
  for (const [col, s] of [...byCol].sort((a, b) => a[0] - b[0])) console.log(col, s.dates, "day>12:", s.dayOver12, s.text.join(" | "));
}
m();
