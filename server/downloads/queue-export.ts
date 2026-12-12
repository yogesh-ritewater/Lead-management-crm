// My queue → Export Excel: the leads of the tab on screen as an .xlsx file.
// A telecaller gets her own list; a manager or admin viewing a telecaller's list passes ?user=ID.
import ExcelJS from "exceljs";
import { and, eq } from "drizzle-orm";
import { db, users } from "@/db";
import { requireUser } from "@/lib/dal";
import { istDate } from "@/lib/day";
import { getQueue, type QueueLead } from "@/lib/queue/service";

const when = (d: Date | null) =>
  d ? d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";

export async function queueExport(req: Request) {
  const me = await requireUser("telecaller", "manager", "admin");
  const sp = new URL(req.url).searchParams;
  const tab = sp.get("tab") || "today";
  let owner = { id: me.id, name: me.name };
  if (me.role !== "telecaller") {
    const id = Number(sp.get("user"));
    const [u] = id
      ? await db.select({ id: users.id, name: users.name }).from(users).where(and(eq(users.id, id), eq(users.role, "telecaller")))
      : [];
    if (!u) return new Response("Pick a telecaller", { status: 400 });
    owner = u;
  }

  const day = istDate();
  const q = await getQueue(owner.id, day);
  const s = q.sections;
  let label: string;
  let rows: { section?: string; l: QueueLead }[];
  if (tab === "today") {
    label = "Today's calls";
    rows = [
      ...s.dueToday.map((l) => ({ section: "Rescheduled calls", l })),
      ...s.confirm.map((l) => ({ section: "Appointment confirmation", l })),
      ...s.fresh.map((l) => ({ section: "New assigned leads", l })),
      ...s.madeToday.map((l) => ({ section: "Today's made calls", l })),
    ];
  } else if (tab === "done") {
    label = "Marked as done";
    rows = q.done.map((l) => ({ l }));
  } else {
    const t = q.tabs.find((x) => x.key === tab);
    if (!t) return new Response("Unknown tab", { status: 400 });
    label = t.label;
    rows = t.leads.map((l) => ({ l }));
  }

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(label.slice(0, 31).replace(/[\\/?*[\]:]/g, " "), { views: [{ state: "frozen", ySplit: 1 }] });
  const withSection = tab === "today";
  ws.columns = [
    ...(withSection ? [{ header: "Section", key: "section", width: 24 }] : []),
    { header: "Lead ID", key: "id", width: 9 },
    { header: "Name", key: "name", width: 26 },
    { header: "Mobile", key: "mobile", width: 14 },
    { header: "District", key: "district", width: 18 },
    { header: "Source", key: "source", width: 12 },
    { header: "Bill ₹", key: "bill", width: 10 },
    { header: "Status", key: "status", width: 18 },
    { header: "Last outcome", key: "outcome", width: 18 },
    { header: "Remarks", key: "remarks", width: 40 },
    { header: "Last called", key: "called", width: 20 },
    { header: "Next call", key: "next", width: 20 },
  ];
  for (const { section, l } of rows)
    ws.addRow({
      section,
      id: l.id,
      name: l.name ?? "",
      mobile: l.mobile ?? "",
      district: l.district ?? "",
      source: l.source ?? "",
      bill: l.bill ? Number(l.bill) : "",
      status: l.status,
      outcome: l.lastOutcome ?? "",
      remarks: l.remarks ?? "",
      called: when(l.lastCalledAt),
      next: when(l.nextCallAt),
    });
  ws.getRow(1).font = { bold: true };
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ws.columns.length } };

  const file = `${owner.name}_${label.replace(/[^A-Za-z0-9]+/g, "_")}_${day}.xlsx`;
  return new Response(new Uint8Array(await wb.xlsx.writeBuffer()), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${file}"`,
      "Cache-Control": "no-store",
    },
  });
}
