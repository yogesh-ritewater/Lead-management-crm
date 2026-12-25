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

/** One candidate number → a clean 10-digit mobile, or null. Fixes the shapes seen in lead files. */
function cleanOne(digits: string): string | null {
  let d = digits;
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2); // 91 98xxxxxxxx
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1); // 0 98xxxxxxxx
  else if (d.length === 11 && d.startsWith("1")) d = d.slice(1); // Meta forms: "p:+1 98xxxxxxxx" (wrong country code)
  else if (d.length === 14 && d.startsWith("9191")) d = d.slice(4); // country code typed twice
  else if (d.length === 13 && d.startsWith("910")) d = d.slice(3); // +91 0 98xxxxxxxx
  return MOBILE_RE.test(d) ? d : null;
}

export type MobileRead = {
  mobile: string | null; // the lead's number, or null when none could be read
  others: string[]; // more valid numbers in the same cell
  raw: string | null; // the cell as written, kept when it was not already a clean 10-digit number
  problem: string | null; // why there is no usable number
  company: boolean; // the company's own number: never a lead
};

/**
 * Reads a mobile cell without losing anything: fixes common shapes ("p:+1…", "+91…", two numbers in one cell)
 * and, when no number can be read, says why so the lead can be kept with "number needs fixing".
 */
export function readMobile(raw: unknown): MobileRead {
  const text = raw == null ? "" : typeof raw === "number" ? raw.toFixed(0) : String(raw).trim();
  if (!text) return { mobile: null, others: [], raw: null, problem: "No mobile number", company: false };
  if (/^\d(\.\d+)?e\+?\d+$/i.test(text))
    return { mobile: null, others: [], raw: text, problem: "Number was rounded by Excel (e.g. 9.88E+09)", company: false };

  const parts = text.split(/[/,;&|]|\s{2,}|\bor\b/i).map((p) => p.replace(/\D/g, "")).filter(Boolean);
  const digits = text.replace(/\D/g, "");
  // Two numbers written next to each other ("9876543210 9123456789") read as 20 digits.
  const all = parts.length > 1 ? parts : digits.length === 20 ? [digits.slice(0, 10), digits.slice(10)] : [digits];
  const found = [...new Set(all.map(cleanOne).filter((m): m is string => !!m))];
  const company = found.length > 0 && found.every((m) => COMPANY_NUMBERS.has(m));
  const usable = found.filter((m) => !COMPANY_NUMBERS.has(m));
  const clean = usable.length === 1 && usable[0] === text;
  if (!usable.length)
    return {
      mobile: null,
      others: [],
      raw: text,
      problem: company ? "Company's own number" : "Not a valid 10-digit mobile",
      company,
    };
  return { mobile: usable[0], others: usable.slice(1), raw: clean ? null : text, problem: null, company: false };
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

/** VL (VocalLabs) is the company's inbound call line: every "VL…" source is Inbound. Other sources stay as written. */
export const isVL = (source: string | null | undefined) => /^\s*vl/i.test(source ?? "");
export const readLeadSource = (source: string | null): string | null => (isVL(source) ? "Inbound" : source);

/** Key used to match district spellings and aliases: "Pune District" → "pune". */
export function districtKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\b(district|dist|dt)\b\.?/g, "")
    .replace(/[^a-z]/g, "");
}
