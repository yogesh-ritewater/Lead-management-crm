// Leads page → Export Excel: every lead matching the filters on screen (all pages), as a formatted .xlsx.
import { PassThrough } from "node:stream";
import ExcelJS from "exceljs";
import { desc, eq, sql } from "drizzle-orm";
import { db, districts, imports, leads, users } from "@/db";
import { requireUser } from "@/lib/dal";
import { formatDay, istDate } from "@/lib/day";
import { referrerName, sourceGroup, UNMAPPED_SOURCE } from "@/lib/lead-source";
import { leadsFilter, type LeadsSearch } from "@/pages/leads/filters";

const MAX_ROWS = 100_000;
const NAVY = "FF0B2545";
const BAND = "FFF4F7FB";

export async function leadsExport(req: Request) {
  await requireUser("manager", "admin");
  const sp = Object.fromEntries(new URL(req.url).searchParams) as LeadsSearch;
  const f = await leadsFilter(sp);

  const rows = await db
    .select({
      id: leads.id,
      code: leads.sheetLeadId,
      leadDate: leads.leadDate,
      name: leads.consumerName,
      first: leads.firstName,
      mobile: leads.mobile,
      written: leads.mobileRaw,
      district: districts.name,
      districtRaw: leads.districtRaw,
      address: leads.address,
      source: sourceGroup,
      referrer: referrerName,
      units: leads.units,
      bill: leads.billAmount,
      status: leads.status,
      owner: users.name,
      lastOutcome: leads.lastOutcome,
      lastCalledAt: leads.lastCalledAt,
      batch: imports.batchNo,
    })
    .from(leads)
    .leftJoin(districts, eq(districts.id, leads.districtId))
    .leftJoin(users, eq(users.id, leads.ownerId))
    .leftJoin(imports, eq(imports.id, leads.importId))
    .where(f.where)
    .orderBy(...(f.closeness ? [sql`${f.closeness} desc`] : []), sql`${leads.leadDate} desc nulls last`, desc(leads.id))
    .limit(MAX_ROWS);

  const tabName = f.tab === "all" ? "All leads" : f.tab === "nonum" ? "Needs a number" : "Unassigned leads";
  // The streaming writer: several times faster than building the whole workbook in memory (50,000 rows).
  const chunks: Buffer[] = [];
  const out = new PassThrough();
  out.on("data", (c: Buffer) => chunks.push(c));
  const wb = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: out, useStyles: true, useSharedStrings: false });
  wb.creator = "Rite Solar Lead CRM";
  wb.created = new Date();
  const ws = wb.addWorksheet(tabName, { views: [{ state: "frozen", ySplit: 4 }], properties: { defaultRowHeight: 18 } });

  const cols: { header: string; key: string; width: number; style?: Partial<ExcelJS.Style> }[] = [
    { header: "Lead ID", key: "id", width: 11, style: { alignment: { horizontal: "left" } } },
    { header: "Lead date", key: "leadDate", width: 13, style: { numFmt: "dd-mmm-yyyy", alignment: { horizontal: "left" } } },
    { header: "Name", key: "name", width: 30 },
    { header: f.tab === "nonum" ? "Written in the file" : "Mobile", key: "mobile", width: 15, style: { numFmt: "@" } },
    { header: "District", key: "district", width: 18 },
    { header: "Address", key: "address", width: 34 },
    { header: "Source", key: "source", width: 16 },
    { header: "Employee / FE / CP", key: "referrer", width: 20 },
    { header: "Units", key: "units", width: 8, style: { numFmt: "#,##0" } },
    { header: "Bill ₹", key: "bill", width: 11, style: { numFmt: "#,##0" } },
    { header: "Status", key: "status", width: 20 },
    { header: "Telecaller", key: "owner", width: 15 },
    { header: "Last outcome", key: "lastOutcome", width: 18 },
    { header: "Last called", key: "lastCalled", width: 13, style: { numFmt: "dd-mmm-yyyy", alignment: { horizontal: "left" } } },
    { header: "Batch", key: "batch", width: 15 },
  ];
  ws.columns = cols.map((c) => ({ key: c.key, width: c.width, style: c.style }));

  // Title and the filters used, above the table.
  const shown = [
    tabName,
    sp.q && `search "${sp.q}"`,
    sp.source && `source ${sp.source}`,
    sp.district && (sp.district === "unmapped" ? "district unmapped" : "district filtered"),
    sp.batch && "one batch",
    sp.status && `status ${sp.status}`,
    sp.owner && (sp.owner === "none" ? "no telecaller" : "one telecaller"),
    (f.from || f.to) && `lead date ${f.from ? formatDay(f.from) : "…"} to ${f.to ? formatDay(f.to) : "…"}`,
  ].filter(Boolean);
  ws.mergeCells(1, 1, 1, cols.length);
  ws.getCell(1, 1).value = "Rite Solar · Leads";
  ws.getCell(1, 1).font = { bold: true, size: 14, color: { argb: NAVY } };
  ws.getRow(1).height = 24;
  ws.mergeCells(2, 1, 2, cols.length);
  ws.getCell(2, 1).value =
    `${shown.join(" · ")} · ${rows.length.toLocaleString("en-IN")} leads · exported ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}` +
    (rows.length >= MAX_ROWS ? ` · first ${MAX_ROWS.toLocaleString("en-IN")} only: narrow the filters for the rest` : "");
  ws.getCell(2, 1).font = { size: 10, color: { argb: "FF5B6573" } };

  const head = ws.getRow(4);
  cols.forEach((c, i) => {
    const cell = head.getCell(i + 1);
    cell.value = c.header;
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } };
    cell.alignment = { vertical: "middle", horizontal: "left" };
    cell.border = { bottom: { style: "thin", color: { argb: NAVY } } };
  });
  head.height = 22;

  const day = (d: string | null) => (d ? new Date(`${d}T00:00:00Z`) : null);
  const num = (v: unknown) => (v === null || v === undefined || v === "" || Number.isNaN(Number(v)) ? null : Number(v));
  for (const r of rows)
    ws.addRow({
      id: r.code ?? r.id,
      leadDate: day(r.leadDate),
      name: r.name || r.first || "",
      mobile: f.tab === "nonum" ? (r.written ?? "") : (r.mobile ?? ""),
      district: r.district ?? (r.districtRaw ? `${r.districtRaw} ?` : ""),
      address: r.address ?? "",
      source: r.source === UNMAPPED_SOURCE ? "" : r.source,
      referrer: r.referrer ?? "",
      units: num(r.units),
      bill: num(r.bill),
      status: r.status,
      owner: r.owner ?? "",
      lastOutcome: r.lastOutcome ?? "",
      lastCalled: r.lastCalledAt ? day(istDate(r.lastCalledAt)) : null,
      batch: r.batch ?? "",
    }).commit();
  // Light banding on every other row: one Excel rule instead of styling each cell (fast for 50,000 rows).
  if (rows.length)
    ws.addConditionalFormatting({
      ref: `A5:${ws.getColumn(cols.length).letter}${4 + rows.length}`,
      rules: [
        {
          type: "expression",
          priority: 1,
          formulae: ["MOD(ROW(),2)=0"],
          style: { fill: { type: "pattern", pattern: "solid", bgColor: { argb: BAND } } },
        },
      ],
    });
  ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: cols.length } };
  ws.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "4:4" };

  const finish = async () => {
    ws.commit();
    await wb.commit();
    return Buffer.concat(chunks);
  };
  const file = `Leads_${tabName.replace(/\s+/g, "_")}_${istDate()}.xlsx`;
  return new Response(new Uint8Array(await finish()), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${file}"`,
      "Cache-Control": "no-store",
    },
  });
}
