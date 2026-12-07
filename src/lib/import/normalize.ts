// Pure helpers for cleaning values from lead files (spec 4.1 and section 7).

/** The company's own numbers, always rejected (spec 4.1). */
export const COMPANY_NUMBERS = new Set(["9228136699", "9240292840", "9228131474"]);

export const MOBILE_RE = /^[6-9][0-9]{9}$/;

/** Strips spaces, +91 and a leading 0. Returns the cleaned digits (may still be invalid). */
export function normalizeMobile(raw: unknown): string {
  if (raw == null) return "";
  // Excel sometimes stores numbers as 9.87654321E9
  let s = typeof raw === "number" ? raw.toFixed(0) : String(raw);
  s = s.replace(/\D/g, "");
  if (s.length === 12 && s.startsWith("91")) s = s.slice(2);
  else if (s.length === 11 && s.startsWith("0")) s = s.slice(1);
  return s;
}

/** Why a mobile can't be imported, or null if it's fine. */
export function mobileProblem(mobile: string): string | null {
  if (!mobile) return "No mobile number";
  if (COMPANY_NUMBERS.has(mobile)) return "Company's own number";
  if (!MOBILE_RE.test(mobile)) return "Not a valid 10-digit mobile";
  return null;
}

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
};

/** Reads dd-mm-yyyy, dd/mm/yyyy, yyyy-mm-dd, Excel dates and Excel serial numbers. Returns YYYY-MM-DD or null. */
export function parseDate(raw: unknown): string | null {
  if (raw == null || raw === "") return null;
  if (raw instanceof Date) {
    if (isNaN(raw.getTime())) return null;
    return iso(raw.getUTCFullYear(), raw.getUTCMonth() + 1, raw.getUTCDate());
  }
  if (typeof raw === "number") {
    if (raw < 20000 || raw > 80000) return null; // not a plausible Excel serial
    return parseDate(new Date(Math.round((raw - 25569) * 86400000)));
  }
  const s = String(raw).trim().split(/[ T]/)[0];
  let m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/);
  if (m) {
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return iso(y, Number(m[2]), Number(m[1]));
  }
  m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return iso(Number(m[1]), Number(m[2]), Number(m[3]));
  if (/^\d{5}$/.test(s)) return parseDate(Number(s));
  return null;
}

/** "₹ 4,250" → "4250"; returns null when there's no number. */
export function parseAmount(raw: unknown): string | null {
  if (raw == null || raw === "") return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? String(raw) : null;
  const s = String(raw).replace(/[₹,\s]/g, "");
  return /^-?\d+(\.\d+)?$/.test(s) ? s : null;
}

export function text(raw: unknown): string | null {
  if (raw == null) return null;
  const s = String(raw).trim();
  return s === "" ? null : s;
}

/** Key used to match district spellings and aliases: "Pune District" → "pune". */
export function districtKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\b(district|dist|dt)\b\.?/g, "")
    .replace(/[^a-z]/g, "");
}
