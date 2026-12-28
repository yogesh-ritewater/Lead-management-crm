// Leads page → Download Excel (admin only): the last 5 days as filtered on screen, all pages, as .xlsx.
// One row per call: a lead called twice in a day has two rows, marked in "Repeat call".
import ExcelJS from "exceljs";
import { requireUser } from "@/lib/dal";
import { formatDay, istDate } from "@/lib/day";
import { allStates } from "@/lib/state";
import { repeatCall } from "@/lib/sheet-export/service";
import { countText, recentLeads, type RecentSearch } from "@/pages/leads/recent/filter";

const NAVY = "FF0B2545";
const LABEL = { new: "New added", called: "Called", booked: "Appointment booked" } as const;
const MON = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "17-12-2026" or "17-Dec-2026" → a real Excel date; anything else stays as written. */
function toDate(v: string | number | undefined) {
  const t = String(v ?? "").trim();
  const m = t.match(/^(\d{2})-(\d{2}|[A-Za-z]{3})-(\d{4})$/);
  if (!m) return t;
  const month = /\d/.test(m[2]) ? Number(m[2]) - 1 : MON.indexOf(m[2].toLowerCase());
  return month < 0 ? t : new Date(Date.UTC(Number(m[3]), month, Number(m[1])));
}

export async function recentLeadsExport(req: Request) {
  await requireUser("admin");
  const sp = Object.fromEntries(new URL(req.url).searchParams) as RecentSearch;
  const { from, to, day, tc, kind, shown } = await recentLeads(sp);
  const stateName = new Map((await allStates()).map((s) => [s.code, s.name]));

  const wb = new ExcelJS.Workbook();
  wb.creator = "Rite Solar Lead CRM";
  const ws = wb.addWorksheet("Leads", { views: [{ state: "frozen", ySplit: 4 }] });
  const date = { numFmt: "dd-mmm-yyyy", alignment: { horizontal: "left" as const } };
  // The columns of the page, in its order; the appointment's date and time are apart, so dates can be sorted.
  const cols: { header: string; width: number; style?: Partial<ExcelJS.Style> }[] = [
    { header: "Activity", width: 30 },
    { header: "Activity date", width: 14, style: date },
    { header: "Lead ID", width: 13 },
    { header: "Name", width: 28 },
    { header: "Telecaller", width: 18 },
    { header: "Mobile", width: 14, style: { numFmt: "@" } },
    { header: "State", width: 18 },
    { header: "District", width: 20 },
    { header: "Source", width: 16 },
    { header: "Stage", width: 24 },
    { header: "Called on", width: 14, style: date },
    { header: "Call time", width: 12, style: { numFmt: "h:mm AM/PM", alignment: { horizontal: "left" } } },
    { header: "Call result", width: 26 },
    { header: "Reason", width: 24 },
    { header: "Repeat call", width: 24 },
    { header: "Appointment date", width: 18, style: date },
    { header: "Visit time", width: 14 },
    { header: "Remarks", width: 44 },
  ];
  ws.columns = cols.map((c) => ({ width: c.width, style: c.style }));

  ws.getCell(1, 1).value = "Rite Solar · Leads";
  ws.getCell(1, 1).font = { bold: true, size: 14, color: { argb: NAVY } };
  const filters = [
    kind ? LABEL[kind] : "Everything",
    day ? formatDay(day) : `${formatDay(from)} to ${formatDay(to)}`,
    tc ? (tc === "—" ? "No telecaller" : tc) : "All telecallers",
    countText(shown),
  ];
  ws.getCell(2, 1).value = filters.join(" · ");
  ws.getCell(2, 1).font = { size: 10, color: { argb: "FF5B6573" } };

  const head = ws.getRow(4);
  cols.forEach((c, i) => {
    const cell = head.getCell(i + 1);
    cell.value = c.header;
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } };
    cell.alignment = { vertical: "middle", horizontal: "left" };
  });
  head.height = 22;

  // c = the lead's RC Lead Tracker row (A–W), see pick() in src/pages/leads/recent/data.ts.
  for (const { day: d, tags, state, call, cells: c } of shown)
    ws.addRow([
      tags.map((t) => LABEL[t]).join(" + "),
      new Date(`${d}T00:00:00Z`),
      c[0],
      c[5] || c[7],
      c[14],
      String(c[8] ?? ""),
      stateName.get(state) ?? state,
      c[9],
      c[2],
      c[15],
      toDate(c[13]),
      call?.time ? (Number(call.time.slice(0, 2)) * 60 + Number(call.time.slice(3))) / 1440 : "", // Excel time of day
      call?.outcome ?? "",
      call?.reason ?? "",
      repeatCall(call),
      toDate(c[17] || c[18]),
      c[19],
      c[21],
    ]);
  ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: cols.length } };

  const file = `Leads_${kind ?? "all"}_${day ?? `${from}_to_${to}`}_downloaded_${istDate()}.xlsx`;
  return new Response(new Uint8Array(await wb.xlsx.writeBuffer()), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${file}"`,
      "Cache-Control": "no-store",
    },
  });
}
