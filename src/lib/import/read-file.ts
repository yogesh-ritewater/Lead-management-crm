// Reads a lead file (.xlsx or .csv) into plain row objects keyed by field name.
// The header row is found by name, not position (spec section 7: Excel headers are on row 3).
import ExcelJS from "exceljs";
import JSZip from "jszip";
import Papa from "papaparse";
import { isInvalidDate, rawCellValues } from "./xlsx-raw";

export type FileKind = "daily" | "missed";

export type Field =
  | "leadDate"
  | "leadSource"
  | "priority"
  | "waStatus"
  | "consumerName"
  | "electricityConsumerNo"
  | "firstName"
  | "mobile"
  | "district"
  | "state"
  | "address"
  | "units"
  | "billAmount"
  | "lastAttempt"
  | "tier"; // batch files only

/** File header (lower case, letters and digits only) → field. */
const HEADERS: Record<string, Field> = {
  dateoflead: "leadDate",
  leaddate: "leadDate",
  leadsource: "leadSource",
  source: "leadSource",
  priority: "priority",
  wastatus: "waStatus",
  consumername: "consumerName",
  name: "consumerName",
  electricityconsumerno: "electricityConsumerNo",
  consumerno: "electricityConsumerNo",
  firstname: "firstName",
  mobile: "mobile",
  mobileno: "mobile",
  mobilenumber: "mobile",
  district: "district",
  state: "state",
  address: "address",
  units: "units",
  billamt: "billAmount",
  billamount: "billAmount",
  lastattempt: "lastAttempt",
  tier: "tier",
};

const headerKey = (v: unknown) =>
  String(v ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

export type RawRow = { rowNumber: number; values: Partial<Record<Field, unknown>> };
export type ReadResult = { kind: FileKind; rows: RawRow[] };

export class ImportFileError extends Error {}

function cellValue(v: ExcelJS.CellValue): unknown {
  if (v == null) return null;
  if (v instanceof Date || typeof v !== "object") return v;
  if ("result" in v) return cellValue(v.result as ExcelJS.CellValue); // formula
  if ("richText" in v) return v.richText.map((t) => t.text).join("");
  if ("text" in v) return v.text; // hyperlink
  if ("error" in v) return null;
  return String(v);
}

function fromGrid(grid: unknown[][], firstRowNumber: number): ReadResult {
  const headerIdx = grid.slice(0, 15).findIndex((r) => r.some((c) => HEADERS[headerKey(c)] === "mobile"));
  if (headerIdx < 0) throw new ImportFileError('Could not find a "Mobile" column in the first 15 rows.');

  const columns = grid[headerIdx].map((c) => HEADERS[headerKey(c)]);
  const kind: FileKind = columns.includes("lastAttempt") && !columns.includes("consumerName") ? "missed" : "daily";

  const rows: RawRow[] = [];
  for (let i = headerIdx + 1; i < grid.length; i++) {
    const values: RawRow["values"] = {};
    let any = false;
    grid[i].forEach((c, j) => {
      const f = columns[j];
      if (!f || c == null || c === "") return;
      values[f] = c;
      any = true;
    });
    if (any) rows.push({ rowNumber: i + firstRowNumber, values });
  }
  return { kind, rows };
}

/** The first sheet (.xlsx) or the whole file (.csv) as a grid of plain cell values. */
export async function readGrid(file: File): Promise<unknown[][]> {
  const name = file.name.toLowerCase();
  const buf = Buffer.from(await file.arrayBuffer());

  if (name.endsWith(".csv")) {
    return Papa.parse<string[]>(buf.toString("utf8").replace(/^﻿/, ""), { skipEmptyLines: false }).data;
  }
  if (name.endsWith(".xlsx")) {
    let wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(buf as unknown as ArrayBuffer);
    } catch {
      // ExcelJS can't read cell notes written by some tools (openpyxl, Google Sheets): drop the notes and try again.
      try {
        wb = new ExcelJS.Workbook();
        await wb.xlsx.load((await withoutNotes(buf)) as unknown as ArrayBuffer);
      } catch {
        throw new ImportFileError("This file could not be read as an Excel (.xlsx) file.");
      }
    }
    const ws = wb.worksheets[0];
    if (!ws) throw new ImportFileError("The Excel file has no sheets.");
    const grid: unknown[][] = [];
    // A number in a date-formatted cell (a mobile in a "Date" column) comes out as an Invalid Date: read it raw.
    const lost = new Map<string, [number, number]>();
    ws.eachRow({ includeEmpty: true }, (row, n) => {
      const vals: unknown[] = [];
      row.eachCell({ includeEmpty: true }, (cell, col) => {
        if (isInvalidDate(cell.value)) lost.set(cell.address, [n - 1, col - 1]);
        vals[col - 1] = cellValue(cell.value);
      });
      grid[n - 1] = vals;
    });
    for (let i = 0; i < grid.length; i++) grid[i] ??= [];
    if (lost.size) {
      const raw = await rawCellValues(buf, 0, new Set(lost.keys()));
      for (const [ref, [r, c]] of lost) grid[r][c] = raw.get(ref) ?? null;
    }
    return grid;
  }
  throw new ImportFileError("Upload an .xlsx or .csv file.");
}

export async function readLeadFile(file: File): Promise<ReadResult> {
  return fromGrid(await readGrid(file), 1);
}

/** The same .xlsx without cell notes (comments and their drawings), which ExcelJS fails on when the path is absolute. */
async function withoutNotes(buf: Buffer): Promise<Buffer> {
  const zip = await JSZip.loadAsync(buf);
  for (const path of Object.keys(zip.files)) {
    if (/^xl\/worksheets\/_rels\/.+\.rels$/.test(path)) {
      const xml = await zip.file(path)!.async("string");
      zip.file(path, xml.replace(/<Relationship\b[^>]*\/(?:comments|vmlDrawing)"[^>]*\/>/g, ""));
    }
  }
  return zip.generateAsync({ type: "nodebuffer" });
}
