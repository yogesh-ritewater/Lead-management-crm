// A number in a cell formatted as a date (e.g. a mobile 9881148348 in a column set to "Date") is too big to be a
// date, so ExcelJS turns it into an Invalid Date and the number is lost. This reads the stored value straight from
// the .xlsx, so the full number can still be used.
import JSZip from "jszip";

const attr = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];

/**
 * Raw stored values ("8446128099") of the given cells ("I1778") on one sheet of an .xlsx.
 * `sheet` is the sheet's name, or its position (0 = first).
 */
export async function rawCellValues(buf: Buffer | ArrayBuffer, sheet: string | number, refs: Set<string>): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!refs.size) return out;
  const zip = await JSZip.loadAsync(buf);
  const book = (await zip.file("xl/workbook.xml")?.async("string")) ?? "";
  const rels = (await zip.file("xl/_rels/workbook.xml.rels")?.async("string")) ?? "";
  const sheets = [...book.matchAll(/<sheet\b[^>]*>/g)].map((m) => m[0]);
  const tag = typeof sheet === "number" ? sheets[sheet] : sheets.find((s) => attr(s, "name")?.replace(/&amp;/g, "&") === sheet);
  const rid = tag && attr(tag, "r:id");
  const rel = rid && [...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => m[0]).find((r) => attr(r, "Id") === rid);
  const target = rel && attr(rel, "Target");
  if (!target) return out;
  const path = target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`;
  const xml = (await zip.file(path)?.async("string")) ?? "";
  for (const m of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const ref = attr(m[1], "r");
    if (!ref || !refs.has(ref)) continue;
    const v = m[2]?.match(/<v>([^<]*)<\/v>/)?.[1];
    if (v && /^-?\d+(\.\d+)?(E\+?\d+)?$/i.test(v)) out.set(ref, Number(v).toFixed(0));
  }
  return out;
}

export const isInvalidDate = (v: unknown): v is Date => v instanceof Date && Number.isNaN(v.getTime());
